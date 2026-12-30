import Toybox.Activity;
import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.Test;
import Toybox.Time;
import Toybox.WatchUi;

// Essais de l'application, compilés seulement avec l'option --unit-test et joués par « monkeydo … /t » sous Windows,
// « -t » ailleurs (node montre/montre.mjs essais). Une fonction d'essai rend vrai quand elle passe. Les suites de
// positions sont synthétiques : cadence d'une seconde, cadence irrégulière, trou de trace, valeurs absentes, pause.

// Les aides des essais (enMs, proche, verifierProche, verifierCap, verifierLignes) sont des fonctions static de la
// classe Planche, annotée (:test) : elles ne partent dans aucune autre construction.

// Essai témoin : il prouve que la chaîne des essais tourne jusqu'à son résumé.
(:test)
function essaiTemoin(logger as Logger) as Boolean {
    var largeur = 260;
    Test.assertEqual(largeur / 2, 130);
    return true;
}

// Distance à une position par seconde : la vitesse lue multipliée par la durée de chaque pas.
(:test)
function essaiDistanceCadenceSeconde(logger as Logger) as Boolean {
    var m = new Mesures(true);
    for (var i = 0; i <= 100; i++) {
        m.ajouter(i.toFloat(), 5.0f, null, null);
    }
    Planche.verifierProche(logger, "distance", m.distanceM, 500.0f, 0.01f);
    return true;
}

// Cadence irrégulière : la même vitesse donne la même distance, quel que soit le découpage du temps.
(:test)
function essaiDistanceCadenceIrreguliere(logger as Logger) as Boolean {
    var m = new Mesures(true);
    var dates = [0.0f, 0.2f, 1.0f, 1.4f, 4.0f, 4.2f, 9.0f, 10.0f] as Array<Float>;
    for (var i = 0; i < dates.size(); i++) {
        m.ajouter(dates[i], 4.0f, null, null);
    }
    Planche.verifierProche(logger, "distance", m.distanceM, 40.0f, 0.01f);
    return true;
}

// Sans vitesse lue, la corde du pas : 0,001 rad de latitude font 6 371 m.
(:test)
function essaiDistanceSansVitesse(logger as Logger) as Boolean {
    var m = new Mesures(true);
    m.ajouter(0.0f, null, 0.0d, 0.0d);
    m.ajouter(5.0f, null, 0.0001d, 0.0d);
    Planche.verifierProche(logger, "distance", m.distanceM, 637.1f, 0.1f);
    return true;
}

// Trou de la trace : la vitesse lue à la reprise ne compte pas sur tout le silence, la corde × 1,5 la borne ; sans
// position d'un côté, le trou ne compte rien.
(:test)
function essaiDistanceTrou(logger as Logger) as Boolean {
    var m = new Mesures(true);
    m.ajouter(0.0f, 5.0f, 0.0d, 0.0d);
    // 60 s de silence, 100 m de corde (100 / 6 371 000 rad), reprise lue à 10 m/s : 150 m au plus, pas 600.
    m.ajouter(60.0f, 10.0f, 100.0d / RAYON_TERRE_M, 0.0d);
    Planche.verifierProche(logger, "trou borné", m.distanceM, 150.0f, 0.1f);
    // Trou plus court que sa borne : la vitesse lue. 20 s à 1 m/s, corde de 100 m : 20 m.
    m.ajouter(80.0f, 1.0f, 200.0d / RAYON_TERRE_M, 0.0d);
    Planche.verifierProche(logger, "trou court", m.distanceM, 170.0f, 0.1f);
    // Position absente à la reprise : rien.
    m.ajouter(100.0f, 8.0f, null, null);
    Planche.verifierProche(logger, "trou sans position", m.distanceM, 170.0f, 0.1f);
    return true;
}

// Valeurs absentes : un point sans vitesse ni position ne fait rien parcourir, la vitesse du moment devient absente,
// et un point qui ne fait pas avancer le temps est ignoré.
(:test)
function essaiValeursAbsentes(logger as Logger) as Boolean {
    var m = new Mesures(true);
    m.ajouter(0.0f, 3.0f, null, null);
    m.ajouter(1.0f, null, null, null);
    Planche.verifierProche(logger, "distance", m.distanceM, 0.0f, 0.001f);
    Test.assert(m.vitesseMs == null);
    m.ajouter(2.0f, 3.0f, null, null);
    m.ajouter(2.0f, 50.0f, null, null);
    m.ajouter(1.5f, 50.0f, null, null);
    Planche.verifierProche(logger, "distance", m.distanceM, 3.0f, 0.001f);
    Planche.verifierProche(logger, "vitesse", m.vitesseMs, 3.0f, 0.001f);
    Test.assert(new Mesures(true).maxRecent(0.0f) == null);
    Test.assertEqual(formaterNoeuds(null, ","), MANQUANT);
    return true;
}

// Pause : le pas de la reprise ne compte rien, et aucune fenêtre du max ne la franchit.
(:test)
function essaiPause(logger as Logger) as Boolean {
    var m = new Mesures(true);
    for (var i = 0; i <= 3; i++) {
        m.ajouter(i.toFloat(), 2.0f, null, null);
    }
    m.reprendre();
    m.ajouter(4.0f, 30.0f, null, null);
    m.ajouter(5.0f, 3.0f, null, null);
    Planche.verifierProche(logger, "distance", m.distanceM, 9.0f, 0.001f);
    // Fenêtres possibles : 0-2, 1-3 (2 m/s) ; 2-4 et 3-5 franchissent la reprise.
    Planche.verifierProche(logger, "max", m.maxRecent(5.0f), 2.0f, 0.001f);
    return true;
}

// Max récent à une position par seconde : la meilleure moyenne sur 2 s, pas le point le plus haut.
(:test)
function essaiMaxCadenceSeconde(logger as Logger) as Boolean {
    var m = new Mesures(true);
    var noeuds = [15.0f, 16.0f, 30.0f, 16.0f, 22.0f, 22.0f, 15.0f] as Array<Float>;
    for (var i = 0; i < noeuds.size(); i++) {
        m.ajouter(i.toFloat(), Planche.enMs(noeuds[i]), null, null);
    }
    // Fenêtres : (16+30)/2 = 23, (30+16)/2 = 23, (16+22)/2 = 19, (22+22)/2 = 22, (22+15)/2 = 18,5.
    Planche.verifierProche(logger, "max", m.maxRecent(6.0f), Planche.enMs(23.0f), 0.001f);
    return true;
}

// Max récent sur 30 s : une pointe plus vieille sort de la fenêtre ; sans fenêtre récente, rien.
(:test)
function essaiMaxFenetre(logger as Logger) as Boolean {
    var m = new Mesures(true);
    for (var i = 0; i <= 60; i++) {
        m.ajouter(i.toFloat(), (i >= 5 && i <= 7) ? 12.0f : 6.0f, null, null);
    }
    Planche.verifierProche(logger, "max sans la pointe", m.maxRecent(60.0f), 6.0f, 0.001f);
    Test.assert(m.maxRecent(200.0f) == null);
    Test.assert(m.pointsGardes() <= 31);
    var n = new Mesures(true);
    for (var i = 0; i <= 40; i++) {
        n.ajouter(i.toFloat(), (i >= 25 && i <= 27) ? 12.0f : 6.0f, null, null);
    }
    Planche.verifierProche(logger, "max avec la pointe", n.maxRecent(40.0f), 12.0f, 0.001f);
    return true;
}

// Max récent à cadence lente ou irrégulière : une fenêtre de 2 s peut tenir entre deux points, sa fin est interpolée.
(:test)
function essaiMaxCadenceIrreguliere(logger as Logger) as Boolean {
    var m = new Mesures(true);
    // Un point toutes les 5 s : chaque fenêtre tient dans un seul pas, sa vitesse est celle du pas.
    var vitesses = [4.0f, 4.0f, 8.0f, 6.0f] as Array<Float>;
    for (var i = 0; i < vitesses.size(); i++) {
        m.ajouter(i * 5.0f, vitesses[i], null, null);
    }
    Planche.verifierProche(logger, "max lent", m.maxRecent(15.0f), 8.0f, 0.001f);
    // Un point toutes les 0,2 s, puis 1 s : même vitesse, même max.
    var n = new Mesures(true);
    var dates = [0.0f, 0.2f, 0.4f, 0.6f, 0.8f, 1.0f, 2.0f, 3.0f, 4.0f] as Array<Float>;
    for (var i = 0; i < dates.size(); i++) {
        n.ajouter(dates[i], 5.0f, null, null);
    }
    Planche.verifierProche(logger, "max rapide", n.maxRecent(4.0f), 5.0f, 0.001f);
    return true;
}

// Trou dans la fenêtre : la fenêtre qui le franchit est écartée.
(:test)
function essaiMaxTrou(logger as Logger) as Boolean {
    var m = new Mesures(true);
    m.ajouter(0.0f, 3.0f, 0.0d, 0.0d);
    m.ajouter(1.0f, 3.0f, 0.0d, 0.0d);
    m.ajouter(2.0f, 3.0f, 0.0d, 0.0d);
    m.ajouter(15.0f, 20.0f, 1000.0d / RAYON_TERRE_M, 0.0d);
    m.ajouter(16.0f, 4.0f, 1000.0d / RAYON_TERRE_M, 0.0d);
    m.ajouter(17.0f, 4.0f, 1000.0d / RAYON_TERRE_M, 0.0d);
    Planche.verifierProche(logger, "max", m.maxRecent(17.0f), 4.0f, 0.001f);
    return true;
}

// Ce que pèsent en mémoire, en octets, les mesures d'une session de vent (anneaux du max, des bords et de la VMG),
// celles d'une session sans vent (anneaux du max seuls), le choix en cours et les cinq familles si elles étaient toutes
// gardées : la mémoire employée relevée avant et après leur création, imprimée dans la sortie des essais. L'essai échoue
// au-delà de plafonds fixés d'après la mesure sur l'Instinct 3 AMOLED (5 560, 1 304, 192 et 1 008 octets), avec une marge
// d'environ 10 % : un anneau agrandi ou un objet de plus se voit ici.
(:test)
function essaiPoidsMemoire(logger as Logger) as Boolean {
    var avant = System.getSystemStats().usedMemory;
    var vent = new Mesures(true);
    var poidsVent = System.getSystemStats().usedMemory - avant;
    avant = System.getSystemStats().usedMemory;
    var sansVent = new Mesures(false);
    var poidsSansVent = System.getSystemStats().usedMemory - avant;
    avant = System.getSystemStats().usedMemory;
    var choisie = activiteDeCode(FAMILLE_VOILE);
    var poidsActivite = System.getSystemStats().usedMemory - avant;
    avant = System.getSystemStats().usedMemory;
    var table = [] as Array<Activite>;
    for (var i = 0; i < FAMILLES.size(); i++) {
        table.add(activiteDeCode(FAMILLES[i]));
    }
    var poidsTable = System.getSystemStats().usedMemory - avant;
    System.println("Poids en mémoire (octets) : mesures de vent " + poidsVent + ", sans vent " + poidsSansVent + ", choix en cours " + poidsActivite + ", cinq familles " + poidsTable);
    Test.assert(vent.bords != null && sansVent.bords == null && choisie.code == FAMILLE_VOILE && table.size() == 5);
    Test.assert(poidsVent <= 6100);
    Test.assert(poidsSansVent <= 1450);
    Test.assert(poidsActivite <= 210);
    Test.assert(poidsTable <= 1110);
    return true;
}

// Mémoire bornée : à cadence très rapide, jamais plus de CAPACITE_MAX points gardés.
(:test)
function essaiMemoireBornee(logger as Logger) as Boolean {
    var m = new Mesures(true);
    for (var i = 0; i < 300; i++) {
        m.ajouter(i * 0.1f, 5.0f, null, null);
    }
    Test.assert(m.pointsGardes() <= CAPACITE_MAX);
    Planche.verifierProche(logger, "max", m.maxRecent(29.9f), 5.0f, 0.001f);
    return true;
}

// GPS perdu : la vitesse du moment devient absente quand la qualité tombe ou que les positions cessent plus de
// SILENCE_GPS_MAX_S secondes, et revient avec le signal. Distance et max n'en dépendent pas.
(:test)
function essaiGpsPerdu(logger as Logger) as Boolean {
    var m = new Mesures(true);
    var gps = new SuiviGps();
    Test.assert(gps.perdu(0));
    for (var t = 0; t <= 10; t++) {
        m.ajouter(t.toFloat(), 8.0f, null, null);
        gps.recevoir(t, true);
    }
    Test.assert(!gps.perdu(10));
    Planche.verifierProche(logger, "vitesse", gps.vitesseDuMoment(m, 10), 8.0f, 0.001f);
    // Les positions cessent : la vitesse tient le silence permis, puis devient absente.
    Planche.verifierProche(logger, "silence permis", gps.vitesseDuMoment(m, 10 + SILENCE_GPS_MAX_S), 8.0f, 0.001f);
    Test.assert(gps.vitesseDuMoment(m, 11 + SILENCE_GPS_MAX_S) == null);
    Test.assert(gps.perdu(11 + SILENCE_GPS_MAX_S));
    // La qualité tombe (dernière position connue) : absente aussitôt, même si les positions arrivent.
    gps.recevoir(12, true);
    m.ajouter(12.0f, 9.0f, null, null);
    Planche.verifierProche(logger, "retour", gps.vitesseDuMoment(m, 12), 9.0f, 0.001f);
    gps.recevoir(13, false);
    Test.assert(gps.vitesseDuMoment(m, 13) == null);
    gps.recevoir(14, false);
    Test.assert(gps.perdu(14));
    // Le signal revient : la vitesse aussi.
    gps.recevoir(15, true);
    m.ajouter(15.0f, 7.0f, null, null);
    Test.assert(!gps.perdu(15));
    Planche.verifierProche(logger, "revenue", gps.vitesseDuMoment(m, 15), 7.0f, 0.001f);
    return true;
}

// Mise en forme : virgule ou point selon la langue, une décimale, tiret long pour une valeur absente.
(:test)
function essaiFormats(logger as Logger) as Boolean {
    Test.assertEqual(formaterDecimale(18.44f, ","), "18,4");
    Test.assertEqual(formaterDecimale(18.46f, "."), "18.5");
    Test.assertEqual(formaterDecimale(0.0f, ","), "0,0");
    Test.assertEqual(formaterDecimale(null, ","), MANQUANT);
    Test.assertEqual(formaterNoeuds(Planche.enMs(23.1f), ","), "23,1");
    Test.assertEqual(formaterKmh(2.5f, ","), "9,0");
    Test.assertEqual(formaterKmh(null, ","), MANQUANT);
    Test.assertEqual(formaterKm(12360.0f, ","), "12,4");
    Test.assertEqual(formaterKm(null, ","), MANQUANT);
    Test.assertEqual(formaterDuree(84 * 60000 + 59000), "1 h 24");
    Test.assertEqual(formaterDuree(2 * 3600000 + 5 * 60000), "2 h 05");
    Test.assertEqual(formaterDuree(37 * 60000), "37 min");
    Test.assertEqual(formaterDuree(0), "0 min");
    Test.assertEqual(formaterDuree(null), MANQUANT);
    Test.assertEqual(formaterDuree(-1), MANQUANT);
    return true;
}

// L'heure de « Général » : sur 24 heures, sur 12 heures (midi, minuit, après-midi), minutes sur deux chiffres.
(:test)
function essaiFormatHeure(logger as Logger) as Boolean {
    Test.assertEqual(formaterHeure(14, 32, true), "14:32");
    Test.assertEqual(formaterHeure(9, 5, true), "9:05");
    Test.assertEqual(formaterHeure(0, 0, true), "0:00");
    Test.assertEqual(formaterHeure(23, 59, true), "23:59");
    Test.assertEqual(formaterHeure(14, 32, false), "2:32");
    Test.assertEqual(formaterHeure(9, 5, false), "9:05");
    Test.assertEqual(formaterHeure(0, 7, false), "12:07");
    Test.assertEqual(formaterHeure(12, 0, false), "12:00");
    Test.assertEqual(formaterHeure(23, 59, false), "11:59");
    return true;
}

// Découpage d'un texte en chiffres (polices de l'application) et lettres (police du système).
(:test)
function essaiDecouperChiffres(logger as Logger) as Boolean {
    var m = decouperChiffres("1 h 24");
    Test.assertEqual(m.size(), 3);
    Test.assertEqual(m[0][0], "1");
    Test.assert(m[0][1]);
    Test.assertEqual(m[1][0], " h ");
    Test.assert(!m[1][1]);
    Test.assertEqual(m[2][0], "24");
    var d = decouperChiffres("12,4 km");
    Test.assertEqual(d.size(), 2);
    Test.assertEqual(d[0][0], "12,4");
    Test.assertEqual(d[1][0], " km");
    var a = decouperChiffres(MANQUANT);
    Test.assertEqual(a.size(), 1);
    Test.assert(a[0][1]);
    Test.assertEqual(decouperChiffres("37 min")[1][0], " min");
    Test.assertEqual(decouperChiffres("").size(), 0);
    return true;
}

// Mise en forme des écrans « VMG » et « Pumping » : degrés, amure, sens de la flèche, côté du repère, tirets quand
// une mesure manque.
(:test)
function essaiFormatsVoile(logger as Logger) as Boolean {
    Test.assertEqual(formaterDegres(240, true), "240°");
    Test.assertEqual(formaterDegres(-120, true), "240°");
    Test.assertEqual(formaterDegres(360, true), "0°");
    Test.assertEqual(formaterDegres(52, false), "52°");
    Test.assertEqual(formaterDegres(null, true), MANQUANT);
    Test.assertEqual(normaliserDegres(725), 5);
    Test.assertEqual(texteAmure(:tribord, "tribord", "bâbord"), "tribord");
    Test.assertEqual(texteAmure(:babord, "tribord", "bâbord"), "bâbord");
    Test.assertEqual(texteAmure(null, "tribord", "bâbord"), MANQUANT);
    Test.assertEqual(sensFleche(true), 1);
    Test.assertEqual(sensFleche(false), -1);
    Test.assertEqual(sensFleche(null), 0);
    Test.assert(angleDuRepere(52, :tribord) == 52);
    Test.assert(angleDuRepere(145, :babord) == -145);
    Test.assert(angleDuRepere(null, :tribord) == null);
    Test.assert(angleDuRepere(52, null) == null);
    Test.assertEqual(formaterCadence(48), "48");
    Test.assertEqual(formaterCadence(null), MANQUANT);
    var m = new MesuresVoile();
    Test.assert(!m.ventConnu());
    Test.assert(m.vmgMs == null && m.cadenceParMin == null && m.amure == null);
    m.directionVentDeg = 240;
    m.origineVent = :saisi;
    Test.assert(m.ventConnu());
    return true;
}

// Une planche synthétique : elle avance par morceaux (cap tenu ou virage régulier, vitesse constante) à hz positions
// par seconde, et donne chaque position à des mesures, avec la vitesse lue et sans cap du GPS. Positions et vitesse
// cohérentes ; clapot optionnel, en degrés, sur le cap.
(:test)
class Planche {

    var mesures as Mesures = new Mesures(true);
    hidden var _hz as Number;
    hidden var _pas as Number = 0;
    hidden var _decalageS as Float = 0.0f;
    hidden var _lat as Double = 0.759d;
    hidden var _lon as Double = 0.068d;
    hidden var _clapotDeg as Float;

    function initialize(hz as Number, clapotDeg as Float) {
        _hz = hz;
        _clapotDeg = clapotDeg;
    }

    // La première position, à la vitesse donnée.
    function partir(vitesse as Float) as Void {
        mesures.ajouter(date(), vitesse, _lat, _lon);
    }

    function date() as Float {
        return _decalageS + _pas.toFloat() / _hz;
    }

    // dureeS secondes de cap capDe à capA (le plus court), à vitesse constante, une position à chaque pas.
    function naviguer(dureeS as Float, capDe as Float, capA as Float, vitesse as Float) as Void {
        var n = (dureeS * _hz + 0.5f).toNumber();
        var virage = ecartDegres(capA, capDe);
        for (var k = 1; k <= n; k++) {
            _pas += 1;
            var t = date();
            var cap = capDe + virage * k / n + _clapotDeg * Math.sin(t / 3.0f).toFloat();
            deplacer(cap, vitesse / _hz);
            mesures.ajouter(t, vitesse, _lat, _lon);
        }
    }

    // dureeS secondes de cap tenu sans aucune position reçue (enregistreur muet), puis une position lue à vitesse.
    function silence(dureeS as Float, cap as Float, vitesseMuette as Float, vitesse as Float) as Void {
        deplacer(cap, vitesseMuette * dureeS);
        _decalageS += dureeS;
        mesures.ajouter(date(), vitesse, _lat, _lon);
    }

    // Une pause de dureeS secondes, sans bouger, puis la reprise à vitesse.
    function pause(dureeS as Float, vitesse as Float) as Void {
        mesures.pause();
        mesures.reprendre();
        _decalageS += dureeS;
        mesures.ajouter(date(), vitesse, _lat, _lon);
    }

    // Un bruit de position à l'arrêt : la position saute de metres dans la direction cap, vitesse lue presque nulle.
    function sautiller(cap as Float, metres as Float, vitesseLue as Float) as Void {
        _pas += 1;
        deplacer(cap, metres);
        mesures.ajouter(date(), vitesseLue, _lat, _lon);
    }

    hidden function deplacer(capDeg as Float, metres as Float) as Void {
        var a = Math.toRadians(capDeg.toDouble());
        _lat = (_lat + metres.toDouble() * Math.cos(a) / RAYON_TERRE_M).toDouble();
        _lon = (_lon + metres.toDouble() * Math.sin(a) / (RAYON_TERRE_M * Math.cos(_lat))).toDouble();
    }

    // Virement : 120 s à 45° et 8 m/s, virage de 6 s jusqu'à 315° à 4 m/s, 90 s à 315° et 7 m/s.
    static function virer(hz as Number) as Bords {
        var p = new Planche(hz, 0.0f);
        p.partir(8.0f);
        p.naviguer(120.0f, 45.0f, 45.0f, 8.0f);
        p.naviguer(6.0f, 45.0f, 315.0f, 4.0f);
        p.naviguer(90.0f, 315.0f, 315.0f, 7.0f);
        return p.bords();
    }

    // Des pas récents synthétiques : cap tenu à vitesse donnée pendant 10 s.
    static function pasAuCap(capDeg as Float, vitesse as Float) as [Float, Float, Float, Float] {
        var a = Math.toRadians(capDeg.toDouble());
        var d = vitesse * 10.0f;
        return [(d * Math.sin(a)).toFloat(), (d * Math.cos(a)).toFloat(), d, 10.0f];
    }

    // Vérifie l'allure tirée d'un cap tenu 10 s à 10 m/s et d'un vent : angle au vent, amure, VMG moyenne et max (m/s,
    // positive au près).
    static function verifierAllure(logger as Logger, capDeg as Float, ventDeg as Number, angle as Number, amure as Symbol, vmg as Float) as Void {
        var v = new MesuresVoile();
        var pas = pasAuCap(capDeg, 10.0f);
        remplirAllure(v, pas, ventDeg);
        if (v.angleAuVentDeg != angle || v.amure != amure) {
            logger.error("cap " + capDeg + ", vent " + ventDeg + " : " + v.angleAuVentDeg + " " + v.amure);
        }
        Test.assert(v.angleAuVentDeg == angle && v.amure == amure);
        var recente = new VmgRecente();
        for (var k = 0; k < 10; k++) {
            recente.ajouterPas(k.toFloat(), (k + 1).toFloat(), pas[0] / 10.0f, pas[1] / 10.0f, pas[2] / 10.0f);
        }
        remplirVmg(v, recente, ventDeg);
        Planche.verifierProche(logger, "VMG", v.vmgMs, vmg.abs(), 0.01f);
        Planche.verifierProche(logger, "VMG max", v.vmgMaxMs, vmg.abs(), 0.01f);
        Test.assert(v.remonte == (vmg >= 0.0f));
    }

    // La VMG des mesures d'une planche, pour un vent donné.
    static function vmgDe(p as Planche, ventDeg as Number) as MesuresVoile {
        var v = new MesuresVoile();
        remplirVmg(v, p.mesures.vmg, ventDeg);
        return v;
    }

    // Les bords des mesures de la planche, celles d'une activité de vent.
    function bords() as Bords {
        return mesures.bords as Bords;
    }

    // Nœuds en m/s, pour écrire les suites dans l'unité du marin.
    static function enMs(noeuds as Float) as Float {
        return noeuds / NOEUDS_PAR_MS;
    }

    // Vrai si a et b diffèrent de moins de tolerance.
    static function proche(a as Float or Double or Null, b as Float or Double, tolerance as Float or Double) as Boolean {
        if (a == null) {
            return false;
        }
        var ecart = a - b;
        return ecart < tolerance && -ecart < tolerance;
    }

    // Vérifie qu'une valeur est proche de l'attendue, en le disant dans le journal sinon.
    static function verifierProche(logger as Logger, nom as String, valeur as Float or Double or Null, attendu as Float or Double, tolerance as Float or Double) as Void {
        if (!proche(valeur, attendu, tolerance)) {
            logger.error(nom + " : " + valeur + " au lieu de " + attendu);
        }
        Test.assert(proche(valeur, attendu, tolerance));
    }

    // Un cap proche de l'attendu, à tolerance degrés près, en passant par 360 s'il le faut.
    static function verifierCap(logger as Logger, nom as String, cap as Float or Null, attendu as Float, tolerance as Float) as Void {
        var bon = cap != null && ecartDegres(cap, attendu).abs() < tolerance;
        if (!bon) {
            logger.error(nom + " : " + cap + " au lieu de " + attendu);
        }
        Test.assert(bon);
    }

    // Vérifie les lignes d'un menu, dans l'ordre, en les disant dans le journal sinon.
    static function verifierLignes(logger as Logger, lignes as Array<Symbol>, attendues as Array<Symbol>) as Void {
        var pareilles = lignes.size() == attendues.size();
        for (var i = 0; pareilles && i < lignes.size(); i++) {
            pareilles = lignes[i] == attendues[i];
        }
        if (!pareilles) {
            logger.error("menu : " + lignes + " au lieu de " + attendues);
        }
        Test.assert(pareilles);
    }

    // Vérifie une suite de nombres entiers, de même.
    static function verifierSuite(logger as Logger, suite as Array<Number>, attendue as Array<Number>) as Void {
        var pareilles = suite.size() == attendue.size();
        for (var i = 0; pareilles && i < suite.size(); i++) {
            pareilles = suite[i] == attendue[i];
        }
        if (!pareilles) {
            logger.error("suite : " + suite + " au lieu de " + attendue);
        }
        Test.assert(pareilles);
    }
}


// Ligne droite : un seul bord, au cap de la route, aucun bord fini ; à 1 Hz et à 5 Hz.
(:test)
function essaiBordDroit(logger as Logger) as Boolean {
    var hz = [1, 5] as Array<Number>;
    for (var i = 0; i < hz.size(); i++) {
        var p = new Planche(hz[i], 0.0f);
        p.partir(8.0f);
        p.naviguer(180.0f, 80.0f, 80.0f, 8.0f);
        var b = p.bords();
        Test.assert(!b.aUnBordFini() && !b.enVirage());
        Planche.verifierCap(logger, "cap", b.capBordEnCours(), 80.0f, 0.5f);
        Planche.verifierProche(logger, "max du bord", b.maxBordEnCours(), 8.0f, 0.01f);
        Test.assert(b.maxDernierBord() == null);
    }
    return true;
}

// Virement : le bord se ferme au virage, le suivant s'ouvre après ; les mêmes bords à 1 Hz et à 5 Hz.
(:test)
function essaiVirement(logger as Logger) as Boolean {
    var hz = [1, 5] as Array<Number>;
    for (var i = 0; i < hz.size(); i++) {
        var b = Planche.virer(hz[i]);
        Test.assert(b.aUnBordFini() && !b.enVirage());
        Planche.verifierCap(logger, "bord fini", b.capDernierBord(), 45.0f, 1.0f);
        Planche.verifierProche(logger, "max du bord fini", b.maxDernierBord(), 8.0f, 0.01f);
        Planche.verifierCap(logger, "bord en cours", b.capBordEnCours(), 315.0f, 2.0f);
        Planche.verifierProche(logger, "max du bord en cours", b.maxBordEnCours(), 7.0f, 0.01f);
    }
    return true;
}

// Empannage : 100 s à 100°, virage de 10 s jusqu'à 20°, 60 s à 20° ; une pointe de vitesse dans le premier bord est
// son max, pas celui du second.
(:test)
function essaiEmpannage(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(7.0f);
    p.naviguer(40.0f, 100.0f, 100.0f, 7.0f);
    p.naviguer(4.0f, 100.0f, 100.0f, 11.0f);
    p.naviguer(56.0f, 100.0f, 100.0f, 7.0f);
    p.naviguer(10.0f, 100.0f, 20.0f, 6.0f);
    p.naviguer(60.0f, 20.0f, 20.0f, 6.5f);
    var b = p.bords();
    Planche.verifierCap(logger, "bord fini", b.capDernierBord(), 100.0f, 1.0f);
    Planche.verifierProche(logger, "pointe du bord fini", b.maxDernierBord(), 11.0f, 0.01f);
    Planche.verifierCap(logger, "bord en cours", b.capBordEnCours(), 20.0f, 2.0f);
    Planche.verifierProche(logger, "max du bord en cours", b.maxBordEnCours(), 6.5f, 0.01f);
    return true;
}

// Manœuvre lente : pendant le virage, aucun bord en cours ; le bord d'avant est fini.
(:test)
function essaiVirageLent(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(8.0f);
    p.naviguer(120.0f, 45.0f, 45.0f, 8.0f);
    p.naviguer(20.0f, 45.0f, 195.0f, 6.0f);
    var b = p.bords();
    Test.assert(b.enVirage());
    Test.assert(b.capBordEnCours() == null && b.maxBordEnCours() == null);
    Planche.verifierCap(logger, "bord fini", b.capDernierBord(), 45.0f, 1.0f);
    return true;
}

// Clapot : le cap qui oscille de ±20° ne coupe pas le bord.
(:test)
function essaiClapot(logger as Logger) as Boolean {
    var p = new Planche(1, 20.0f);
    p.partir(8.0f);
    p.naviguer(300.0f, 200.0f, 200.0f, 8.0f);
    var b = p.bords();
    Test.assert(!b.aUnBordFini());
    Planche.verifierCap(logger, "cap", b.capBordEnCours(), 200.0f, 5.0f);
    return true;
}

// Arrêt, cap bruité : la position saute de 2 m dans tous les sens, la vitesse lue est presque nulle. Les pas pèsent leur
// distance (la vitesse lue), donc presque rien : ni cap, ni bord fini, ni angle au vent.
(:test)
function essaiArretBruite(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(0.05f);
    for (var k = 0; k < 90; k++) {
        p.sautiller((k * 137 % 360).toFloat(), 2.0f, 0.05f);
    }
    var b = p.bords();
    Test.assert(!b.aUnBordFini() && !b.enVirage());
    Test.assert(b.capBordEnCours() == null);
    var v = new MesuresVoile();
    remplirAllure(v, b.pasRecents(ALLURE_FENETRE_S, ALLURE_PART_MIN), 240);
    remplirVmg(v, p.mesures.vmg, 240);
    Test.assert(v.angleAuVentDeg == null && v.amure == null && v.vmgMs == null);
    return true;
}

// Cadence irrégulière : des pas de 0,2 s à 3 s donnent les mêmes bords que la seconde.
(:test)
function essaiBordsCadenceIrreguliere(logger as Logger) as Boolean {
    var p = new Planche(5, 0.0f);
    p.partir(8.0f);
    var cap = 45.0f;
    // Morceaux de durées inégales : chaque appel de 0,2 s à 3 s ne donne qu'une position.
    var durees = [0.2f, 1.0f, 3.0f, 0.4f, 2.2f, 0.6f, 1.6f] as Array<Float>;
    var t = 0.0f;
    var k = 0;
    while (t < 216.0f) {
        var d = durees[k % durees.size()];
        k += 1;
        var vitesse = 8.0f;
        var capFin = cap;
        if (t >= 120.0f && t < 126.0f) {
            capFin = 315.0f;
            vitesse = 4.0f;
        } else if (t >= 126.0f) {
            cap = 315.0f;
            capFin = 315.0f;
            vitesse = 7.0f;
        }
        p.silence(d, capFin, vitesse, vitesse);
        cap = capFin;
        t += d;
    }
    var b = p.bords();
    Planche.verifierCap(logger, "bord fini", b.capDernierBord(), 45.0f, 1.0f);
    Planche.verifierCap(logger, "bord en cours", b.capBordEnCours(), 315.0f, 2.0f);
    Planche.verifierProche(logger, "max du bord fini", b.maxDernierBord(), 8.0f, 0.01f);
    return true;
}

// Virage entier dans un seul pas : l'enregistreur se tait 22 s pendant le virage (un trou de la trace). Les deux bords
// sont reconnus, et aucune fenêtre du max ne franchit le trou.
(:test)
function essaiVirageUnSeulPas(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(5.0f);
    p.naviguer(120.0f, 45.0f, 45.0f, 5.0f);
    p.silence(22.0f, 180.0f, 3.0f, 3.0f);
    p.naviguer(120.0f, 315.0f, 315.0f, 5.0f);
    var b = p.bords();
    Planche.verifierCap(logger, "bord fini", b.capDernierBord(), 45.0f, 1.0f);
    Planche.verifierCap(logger, "bord en cours", b.capBordEnCours(), 315.0f, 1.0f);
    Planche.verifierProche(logger, "max du bord en cours", b.maxBordEnCours(), 5.0f, 0.01f);
    return true;
}

// Trou de la trace en ligne droite : une reprise lue très vite ne gonfle pas le max du bord ; la VMG est absente tant
// que sa fenêtre franchit le trou, puis revient.
(:test)
function essaiTrouBords(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(6.0f);
    p.naviguer(60.0f, 240.0f, 240.0f, 6.0f);
    p.silence(20.0f, 240.0f, 6.0f, 15.0f);
    var b = p.bords();
    Test.assert(b.pasRecents(ALLURE_FENETRE_S, ALLURE_PART_MIN) == null);
    Test.assert(Planche.vmgDe(p, 240).vmgMs == null);
    p.naviguer(12.0f, 240.0f, 240.0f, 6.0f);
    Test.assert(!b.aUnBordFini());
    Planche.verifierProche(logger, "max du bord", b.maxBordEnCours(), 6.0f, 0.01f);
    Planche.verifierProche(logger, "VMG revenue", Planche.vmgDe(p, 240).vmgMs, 6.0f, 0.01f);
    var v = new MesuresVoile();
    remplirAllure(v, b.pasRecents(ALLURE_FENETRE_S, ALLURE_PART_MIN), 240);
    Test.assert(v.angleAuVentDeg == 0);
    return true;
}

// Pause : elle ferme le bord, qui devient le dernier bord fini ; la reprise en ouvre un autre.
(:test)
function essaiPauseFermeBord(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(8.0f);
    p.naviguer(100.0f, 90.0f, 90.0f, 8.0f);
    p.pause(300.0f, 6.0f);
    var b = p.bords();
    Test.assert(b.aUnBordFini());
    Planche.verifierProche(logger, "max du bord fini", b.maxDernierBord(), 8.0f, 0.01f);
    p.naviguer(60.0f, 90.0f, 90.0f, 6.0f);
    Planche.verifierProche(logger, "max du bord en cours", b.maxBordEnCours(), 6.0f, 0.01f);
    Planche.verifierProche(logger, "max gardé", b.maxDernierBord(), 8.0f, 0.01f);
    // Distance : la pause n'est pas parcourue.
    Planche.verifierProche(logger, "distance", p.mesures.distanceM, 1160.0f, 0.5f);
    return true;
}

// Max à montrer : celui des 30 dernières secondes avant le premier bord fini, puis celui du dernier bord fini, gardé
// jusqu'à la fin du suivant.
(:test)
function essaiMaxAMontrer(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(8.0f);
    p.naviguer(120.0f, 45.0f, 45.0f, 8.0f);
    var b = p.bords();
    var avant = maxAMontrer(b, p.mesures.maxRecent(p.date()));
    Test.assert(avant[0] == :recent);
    Planche.verifierProche(logger, "max récent", avant[1], 8.0f, 0.01f);
    p.naviguer(6.0f, 45.0f, 315.0f, 4.0f);
    p.naviguer(60.0f, 315.0f, 315.0f, 10.0f);
    var apres = maxAMontrer(b, p.mesures.maxRecent(p.date()));
    Test.assert(apres[0] == :bord);
    Planche.verifierProche(logger, "max du bord fini, pas le récent", apres[1], 8.0f, 0.01f);
    p.naviguer(6.0f, 315.0f, 45.0f, 4.0f);
    p.naviguer(30.0f, 45.0f, 45.0f, 6.0f);
    Planche.verifierProche(logger, "bord suivant fini", maxAMontrer(b, null)[1], 10.0f, 0.01f);
    return true;
}

// Mémoire bornée : à dix positions par seconde, jamais plus de CAPACITE_BORDS points gardés, et le bord tient.
(:test)
function essaiMemoireBords(logger as Logger) as Boolean {
    var p = new Planche(10, 0.0f);
    p.partir(5.0f);
    p.naviguer(100.0f, 30.0f, 30.0f, 5.0f);
    var b = p.bords();
    Test.assert(b.pointsGardes() <= CAPACITE_BORDS);
    Test.assert(!b.aUnBordFini());
    Planche.verifierProche(logger, "max", b.maxBordEnCours(), 5.0f, 0.01f);
    var q = new Planche(1, 0.0f);
    q.partir(5.0f);
    q.naviguer(300.0f, 30.0f, 30.0f, 5.0f);
    Test.assert(q.bords().pointsGardes() <= 16);
    return true;
}

// Angle au vent, amure et VMG aux quatre allures et aux bornes : face au vent, vent arrière, passage par 360°.
(:test)
function essaiAllure(logger as Logger) as Boolean {
    var cos50 = 10.0f * Math.cos(Math.toRadians(50.0d)).toFloat();
    var cos145 = 10.0f * Math.cos(Math.toRadians(145.0d)).toFloat();
    // Vent du 240 : au près tribord (vent reçu à droite) et bâbord, au portant tribord et bâbord.
    Planche.verifierAllure(logger, 190.0f, 240, 50, :tribord, cos50);
    Planche.verifierAllure(logger, 290.0f, 240, 50, :babord, cos50);
    Planche.verifierAllure(logger, 95.0f, 240, 145, :tribord, cos145);
    Planche.verifierAllure(logger, 25.0f, 240, 145, :babord, cos145);
    // Face au vent : 0°, toute la vitesse en VMG ; vent arrière : 180°, toute la vitesse vers le bas.
    Planche.verifierAllure(logger, 240.0f, 240, 0, :babord, 10.0f);
    Planche.verifierAllure(logger, 60.0f, 240, 180, :tribord, -10.0f);
    // Passage par 360° : vent du 5, cap 355 ; vent du 355, cap 15.
    Planche.verifierAllure(logger, 355.0f, 5, 10, :tribord, 10.0f * Math.cos(Math.toRadians(10.0d)).toFloat());
    Planche.verifierAllure(logger, 15.0f, 355, 20, :babord, 10.0f * Math.cos(Math.toRadians(20.0d)).toFloat());
    Planche.verifierAllure(logger, 0.0f, 0, 0, :babord, 10.0f);
    // Absents : vent inconnu, pas manquants, et à l'arrêt ; à 3 m/s, angle et amure présents.
    var v = new MesuresVoile();
    remplirAllure(v, Planche.pasAuCap(190.0f, 10.0f), null);
    Test.assert(v.vmgMs == null && v.angleAuVentDeg == null && v.amure == null && v.remonte == null);
    remplirAllure(v, null, 240);
    Test.assert(v.vmgMs == null && v.angleAuVentDeg == null);
    remplirAllure(v, Planche.pasAuCap(190.0f, 3.0f), 240);
    Test.assert(v.vmgMs == null && v.remonte == null && v.angleAuVentDeg == 50 && v.amure == :tribord);
    remplirAllure(v, Planche.pasAuCap(190.0f, 0.5f), 240);
    Test.assert(v.angleAuVentDeg == null && v.amure == null);
    return true;
}

// VMG sur une suite constante, à 1 Hz et à 5 Hz : absente avant 10 s de mesures, puis moyenne et max égaux à la vitesse
// multipliée par le cosinus de l'angle au vent ; angle et amure suivent le cap.
(:test)
function essaiVmgConstante(logger as Logger) as Boolean {
    var hz = [1, 5] as Array<Number>;
    var attendue = 9.0f * Math.cos(Math.toRadians(50.0d)).toFloat();
    for (var i = 0; i < hz.size(); i++) {
        var p = new Planche(hz[i], 0.0f);
        p.partir(9.0f);
        p.naviguer(9.0f, 190.0f, 190.0f, 9.0f);
        Test.assert(Planche.vmgDe(p, 240).vmgMs == null);
        p.naviguer(1.0f, 190.0f, 190.0f, 9.0f);
        Planche.verifierProche(logger, "VMG à 10 s", Planche.vmgDe(p, 240).vmgMs, attendue, 0.01f);
        p.naviguer(30.0f, 190.0f, 190.0f, 9.0f);
        var v = Planche.vmgDe(p, 240);
        Planche.verifierProche(logger, "VMG moyenne", v.vmgMs, attendue, 0.01f);
        Planche.verifierProche(logger, "VMG max", v.vmgMaxMs, attendue, 0.01f);
        Test.assert(v.remonte == true);
        remplirAllure(v, p.bords().pasRecents(ALLURE_FENETRE_S, ALLURE_PART_MIN), 240);
        Test.assert(v.amure == :tribord && v.angleAuVentDeg == 50);
        // À pied, 1,5 m/s au près : une VMG et son max ; à l'arrêt (0,3 m/s), un tiret.
        var marche = new Planche(hz[i], 0.0f);
        marche.partir(1.5f);
        marche.naviguer(30.0f, 190.0f, 190.0f, 1.5f);
        var aPied = Planche.vmgDe(marche, 240);
        Planche.verifierProche(logger, "VMG à pied", aPied.vmgMs, 1.5f * Math.cos(Math.toRadians(50.0d)).toFloat(), 0.01f);
        Planche.verifierProche(logger, "max à pied", aPied.vmgMaxMs, 1.5f * Math.cos(Math.toRadians(50.0d)).toFloat(), 0.01f);
        Test.assert(aPied.remonte == true);
        var arret = new Planche(hz[i], 0.0f);
        arret.partir(0.3f);
        arret.naviguer(30.0f, 190.0f, 190.0f, 0.3f);
        Test.assert(Planche.vmgDe(arret, 240).vmgMs == null && Planche.vmgDe(arret, 240).vmgMaxMs == null);
        Test.assertEqual(formaterNoeuds(Planche.vmgDe(arret, 240).vmgMs, ","), MANQUANT);
    }
    return true;
}

// Un bord au près, avec une pointe de 5 s, puis un bord au portant : le max suit le sens de la moyenne (la plus haute
// au près, la meilleure descente au portant), la flèche le signe de la moyenne ; à 1 Hz et à 5 Hz.
(:test)
function essaiVmgPresPuisPortant(logger as Logger) as Boolean {
    var hz = [1, 5] as Array<Number>;
    var pres = Math.cos(Math.toRadians(50.0d)).toFloat();
    var portant = Math.cos(Math.toRadians(145.0d)).toFloat();
    for (var i = 0; i < hz.size(); i++) {
        var p = new Planche(hz[i], 0.0f);
        p.partir(9.0f);
        p.naviguer(20.0f, 190.0f, 190.0f, 9.0f);
        p.naviguer(5.0f, 190.0f, 190.0f, 12.0f);
        p.naviguer(15.0f, 190.0f, 190.0f, 9.0f);
        var v = Planche.vmgDe(p, 240);
        Test.assert(v.remonte == true);
        Planche.verifierProche(logger, "moyenne au près", v.vmgMs, (5.0f * 12.0f + 25.0f * 9.0f) / 30.0f * pres, 0.01f);
        Planche.verifierProche(logger, "max au près", v.vmgMaxMs, 12.0f * pres, 0.01f);
        // Demi-fenêtre au portant : la moyenne descend déjà, le max est la meilleure descente.
        p.naviguer(15.0f, 95.0f, 95.0f, 9.0f);
        v = Planche.vmgDe(p, 240);
        Test.assert(v.remonte == false);
        Planche.verifierProche(logger, "moyenne mêlée", v.vmgMs, -(15.0f * 9.0f * pres + 15.0f * 9.0f * portant) / 30.0f, 0.02f);
        Planche.verifierProche(logger, "max au portant", v.vmgMaxMs, -9.0f * portant, 0.01f);
        p.naviguer(20.0f, 95.0f, 95.0f, 9.0f);
        v = Planche.vmgDe(p, 240);
        Planche.verifierProche(logger, "moyenne au portant", v.vmgMs, -9.0f * portant, 0.01f);
        Test.assert(sensFleche(v.remonte) == -1);
    }
    return true;
}

// La fenêtre grandit de 10 à 30 s, puis glisse : vent dans l'axe du cap, la VMG est la vitesse.
(:test)
function essaiVmgFenetreGrandit(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(6.0f);
    p.naviguer(10.0f, 240.0f, 240.0f, 6.0f);
    Planche.verifierProche(logger, "10 s", Planche.vmgDe(p, 240).vmgMs, 6.0f, 0.01f);
    p.naviguer(10.0f, 240.0f, 240.0f, 6.0f);
    p.naviguer(10.0f, 240.0f, 240.0f, 10.0f);
    Planche.verifierProche(logger, "30 s", Planche.vmgDe(p, 240).vmgMs, (20.0f * 6.0f + 10.0f * 10.0f) / 30.0f, 0.01f);
    p.naviguer(15.0f, 240.0f, 240.0f, 10.0f);
    var v = Planche.vmgDe(p, 240);
    Planche.verifierProche(logger, "fenêtre glissée", v.vmgMs, (5.0f * 6.0f + 25.0f * 10.0f) / 30.0f, 0.01f);
    Planche.verifierProche(logger, "max", v.vmgMaxMs, 10.0f, 0.01f);
    return true;
}

// Cadence irrégulière (pas de 0,2 à 3 s) : les mêmes moyenne et max qu'à la seconde.
(:test)
function essaiVmgCadenceIrreguliere(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(7.0f);
    var durees = [0.2f, 1.0f, 3.0f, 0.4f, 2.2f, 0.6f, 1.6f] as Array<Float>;
    var t = 0.0f;
    var k = 0;
    while (t < 45.0f) {
        var d = durees[k % durees.size()];
        p.silence(d, 240.0f, 7.0f, 7.0f);
        t += d;
        k += 1;
    }
    var v = Planche.vmgDe(p, 240);
    Planche.verifierProche(logger, "moyenne", v.vmgMs, 7.0f, 0.01f);
    Planche.verifierProche(logger, "max", v.vmgMaxMs, 7.0f, 0.01f);
    return true;
}

// Trou de la trace, GPS perdu (pas de 6 s) et pause : la VMG ne les franchit pas, elle repart de zéro et revient après
// 10 s de mesures.
(:test)
function essaiVmgCoupures(logger as Logger) as Boolean {
    var p = new Planche(1, 0.0f);
    p.partir(7.0f);
    p.naviguer(30.0f, 240.0f, 240.0f, 7.0f);
    p.silence(20.0f, 240.0f, 7.0f, 7.0f);
    p.naviguer(9.0f, 240.0f, 240.0f, 7.0f);
    Test.assert(Planche.vmgDe(p, 240).vmgMs == null);
    p.naviguer(1.0f, 240.0f, 240.0f, 7.0f);
    Planche.verifierProche(logger, "après le trou", Planche.vmgDe(p, 240).vmgMs, 7.0f, 0.01f);
    p.silence(6.0f, 240.0f, 7.0f, 7.0f);
    Test.assert(Planche.vmgDe(p, 240).vmgMs == null);
    p.naviguer(10.0f, 240.0f, 240.0f, 7.0f);
    Planche.verifierProche(logger, "après le GPS perdu", Planche.vmgDe(p, 240).vmgMs, 7.0f, 0.01f);
    p.pause(120.0f, 7.0f);
    p.naviguer(9.0f, 240.0f, 240.0f, 7.0f);
    Test.assert(Planche.vmgDe(p, 240).vmgMs == null);
    p.naviguer(1.0f, 240.0f, 240.0f, 7.0f);
    Planche.verifierProche(logger, "après la pause", Planche.vmgDe(p, 240).vmgMs, 7.0f, 0.01f);
    return true;
}

// Changement de vent saisi en session : la VMG repart de zéro ; le même vent validé de nouveau ne la coupe pas.
(:test)
function essaiVmgChangementDeVent(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.activite = FAMILLE_VOILE;
    e.saisirDirection(240);
    // Les mesures d'une session partie, sans session de la montre.
    var p = new Planche(1, 0.0f);
    e.mesures = p.mesures;
    var vmg = p.mesures.vmg as VmgRecente;
    p.partir(7.0f);
    p.naviguer(30.0f, 240.0f, 240.0f, 7.0f);
    Test.assert(vmg.moyenne() != null);
    e.saisirDirection(240);
    Test.assert(vmg.moyenne() != null);
    e.saisirDirection(250);
    Test.assert(vmg.moyenne() == null);
    p.naviguer(10.0f, 240.0f, 240.0f, 7.0f);
    Planche.verifierProche(logger, "nouveau vent", Planche.vmgDe(p, 250).vmgMs, 7.0f * Math.cos(Math.toRadians(10.0d)).toFloat(), 0.01f);
    e.effacerDirection();
    Test.assert(vmg.moyenne() == null);
    return true;
}

// Dates avant l'origine (une position datée un peu avant l'heure de la montre qui a fixé l'origine) : les cases des
// secondes négatives sont rangées comme les autres, sans sortir du tableau.
(:test)
function essaiVmgDatesNegatives(logger as Logger) as Boolean {
    var r = new VmgRecente();
    for (var k = -20; k < 20; k++) {
        r.ajouterPas(k.toFloat() - 0.5f, k.toFloat() + 0.5f, 0.0f, 6.0f, 6.0f);
    }
    var v = new MesuresVoile();
    remplirVmg(v, r, 0);
    Planche.verifierProche(logger, "moyenne", v.vmgMs, 6.0f, 0.01f);
    Planche.verifierProche(logger, "max", v.vmgMaxMs, 6.0f, 0.01f);
    Test.assert(r.cases() <= VMG_MOYENNE_S);
    return true;
}

// Mémoire bornée : à dix positions par seconde pendant 100 s, jamais plus de VMG_MOYENNE_S cases, mêmes chiffres.
(:test)
function essaiVmgMemoire(logger as Logger) as Boolean {
    var p = new Planche(10, 0.0f);
    p.partir(8.0f);
    p.naviguer(100.0f, 240.0f, 240.0f, 8.0f);
    Test.assert((p.mesures.vmg as VmgRecente).cases() <= VMG_MOYENNE_S);
    var v = Planche.vmgDe(p, 240);
    Planche.verifierProche(logger, "moyenne", v.vmgMs, 8.0f, 0.01f);
    Planche.verifierProche(logger, "max", v.vmgMaxMs, 8.0f, 0.01f);
    return true;
}

// Saisie du vent par pas de 5°, en boucle à 360° ; rose des vents ; cap entre deux positions ; écart de caps.
(:test)
function essaiSaisieVent(logger as Logger) as Boolean {
    Test.assertEqual(pasSaisieVent(240, 1), 245);
    Test.assertEqual(pasSaisieVent(240, -1), 235);
    Test.assertEqual(pasSaisieVent(355, 1), 0);
    Test.assertEqual(pasSaisieVent(0, -1), 355);
    var noms = "N,NNE,NE,ENE,E,ESE,SE,SSE,S,SSO,SO,OSO,O,ONO,NO,NNO";
    var attendus = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
    // Les seize directions, chacune au milieu de son secteur de 22,5° (0, 22, 45, 67…).
    for (var i = 0; i < 16; i++) {
        Test.assertEqual(roseDesVents(i * 45 / 2, noms), attendus[i]);
    }
    Test.assertEqual(roseDesVents(11, noms), "N");
    Test.assertEqual(roseDesVents(12, noms), "NNE");
    Test.assertEqual(roseDesVents(240, noms), "OSO");
    // Passage par 360° : le dernier secteur rejoint le nord, un angle négatif ou d'un tour de plus est ramené.
    Test.assertEqual(roseDesVents(348, noms), "NNO");
    Test.assertEqual(roseDesVents(349, noms), "N");
    Test.assertEqual(roseDesVents(355, noms), "N");
    Test.assertEqual(roseDesVents(360, noms), "N");
    Test.assertEqual(roseDesVents(-120, noms), "OSO");
    // Cas limites : direction absente, texte d'un seul nom, texte trop court pour le rang cherché.
    Test.assertEqual(roseDesVents(null, noms), MANQUANT);
    Test.assertEqual(roseDesVents(0, "N"), "N");
    Test.assertEqual(roseDesVents(90, "N,NNE"), MANQUANT);
    var r = Math.PI / 180.0d;
    Planche.verifierCap(logger, "nord", capEntre(0.0d, 0.0d, r, 0.0d), 0.0f, 0.01f);
    Planche.verifierCap(logger, "est", capEntre(0.0d, 0.0d, 0.0d, r), 90.0f, 0.01f);
    Planche.verifierCap(logger, "sud", capEntre(r, 0.0d, 0.0d, 0.0d), 180.0f, 0.01f);
    Planche.verifierCap(logger, "ouest", capEntre(0.0d, r, 0.0d, 0.0d), 270.0f, 0.01f);
    Planche.verifierProche(logger, "écart", ecartDegres(10.0f, 350.0f), 20.0f, 0.001f);
    Planche.verifierProche(logger, "écart négatif", ecartDegres(350.0f, 10.0f), -20.0f, 0.001f);
    Planche.verifierProche(logger, "demi-tour", ecartDegres(180.0f, 0.0f), -180.0f, 0.001f);
    return true;
}

// Cap et corde d'un pas d'une seconde, à 43° N et 3° E : à 1, 3, 6 et 10 m/s, aux caps 0°, 45°, 90°, 200° et 315°,
// le cap est juste à moins d'un demi-degré et la corde à 1 % près ; de même pour un pas qui franchit le méridien 180°.
(:test)
function essaiCapPasCourt(logger as Logger) as Boolean {
    var lat = Math.toRadians(43.0d).toDouble();
    var lon = Math.toRadians(3.0d).toDouble();
    var vitesses = [1.0d, 3.0d, 6.0d, 10.0d] as Array<Double>;
    var caps = [0.0d, 45.0d, 90.0d, 200.0d, 315.0d] as Array<Double>;
    var pire = 0.0f;
    for (var i = 0; i < vitesses.size(); i++) {
        for (var j = 0; j < caps.size(); j++) {
            var a = Math.toRadians(caps[j]);
            var lat2 = (lat + vitesses[i] * Math.cos(a) / RAYON_TERRE_M).toDouble();
            var lon2 = (lon + vitesses[i] * Math.sin(a) / (RAYON_TERRE_M * Math.cos(lat))).toDouble();
            var ecart = ecartDegres(capEntre(lat, lon, lat2, lon2), caps[j].toFloat()).abs();
            if (ecart > pire) {
                pire = ecart;
            }
            Planche.verifierProche(logger, "corde", distanceEntre(lat, lon, lat2, lon2), vitesses[i], vitesses[i] / 100.0d);
        }
    }
    logger.debug("pire erreur de cap : " + pire + "°");
    Test.assert(pire < 0.5f);
    // Vers l'est à travers le méridien 180° : de 180° - 0,5 µrad à -180° + 0,5 µrad, à l'équateur (6,4 m).
    var demiTour = 3.141592653589793d;
    var ouest = demiTour - 0.0000005d;
    var est = -demiTour + 0.0000005d;
    Planche.verifierCap(logger, "méridien vers l'est", capEntre(0.0d, ouest, 0.0d, est), 90.0f, 0.5f);
    Planche.verifierCap(logger, "méridien vers l'ouest", capEntre(0.0d, est, 0.0d, ouest), 270.0f, 0.5f);
    Planche.verifierProche(logger, "corde au méridien", distanceEntre(0.0d, ouest, 0.0d, est), 6.371d, 0.07d);
    return true;
}

// Les cinq familles : leur ordre, leurs codes (fixés, écrits dans le fichier), ce que chacune saisit, son unité, son sport
// Garmin, ses écrans, ses logos ; la famille d'un code, activités de Gtracker et codes à venir compris ; la famille
// gardée en mémoire (absente ou illisible : la voile) ; options de la session selon le choix, qui ne change plus une fois
// la session partie.
(:test)
function essaiFamilles(logger as Logger) as Boolean {
    Test.assertEqual(FAMILLES.size(), 5);
    var codes = [9, 20, 40, 60, 80] as Array<Number>;
    var saisies = [:vent, :aucune, :aucune, :vagues, :aucune] as Array<Symbol>;
    var sports = [
        (Activity has :SPORT_SAILING) ? Activity.SPORT_SAILING : Activity.SPORT_GENERIC,
        Activity.SPORT_RUNNING,
        Activity.SPORT_CYCLING,
        (Activity has :SPORT_SURFING) ? Activity.SPORT_SURFING : Activity.SPORT_GENERIC,
        Activity.SPORT_RUNNING
    ] as Array<Activity.Sport>;
    var e = new Enregistreur();
    e.activite = FAMILLES[0];
    for (var i = 0; i < 5; i++) {
        var famille = activiteDeCode(FAMILLES[i]);
        Test.assertEqual(famille.code, codes[i]);
        Test.assertEqual(familleDeCode(codes[i]), codes[i]);
        Test.assert(famille.saisie == saisies[i]);
        // La voile et le surf en nœuds, avec leur boussole ; les autres en km/h, sans boussole.
        Test.assert(famille.enNoeuds() == (i == 0 || i == 3));
        Test.assert(famille.boussoleALOuverture() == (i == 0 || i == 3));
        Test.assert(ressourceLogo(codes[i], true) != null && ressourceLogo(codes[i], false) != null);
        // « VMG » pour la voile seule.
        Test.assert((ecransOfferts(famille).size() > 1) == (i == 0));
        // Aucune activité reçue du téléphone.
        Test.assertEqual(activitesDe(codes[i]).size(), 0);
        // Le bouton du bas à gauche les parcourt dans cet ordre ; nom et sport de la session.
        Test.assertEqual(e.activiteCourante().code, codes[i]);
        var options = e.optionsDeSession();
        Test.assert(options[:sport] == sports[i]);
        Test.assertEqual(options[:name] as String, WatchUi.loadResource(famille.nom) as String);
        e.ouverture.changerSport(e, 1);
    }
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    e.ouverture.changerSport(e, -1);
    Test.assertEqual(e.activite, FAMILLE_ENTRAINEMENT);
    e.etat = EN_COURS;
    e.ouverture.changerSport(e, 1);
    Test.assertEqual(e.activite, FAMILLE_ENTRAINEMENT);
    // Les plages de codes : activités de Gtracker (1 à 8), puis celles à venir.
    var deCodes = [1, 3, 4, 8, 19, 21, 39, 59, 79, 99] as Array<Number>;
    var attendues = [9, 9, 60, 60, 9, 20, 20, 40, 60, 80] as Array<Number>;
    for (var i = 0; i < deCodes.size(); i++) {
        Test.assertEqual(familleDeCode(deCodes[i]), attendues[i]);
    }
    // Un code que la table ne connaît pas encore : comme sa famille, sous son propre code.
    Test.assertEqual(activiteDeCode(25).code, 25);
    Test.assert(activiteDeCode(25).rangement == :course && ressourceLogo(25, true) == null);
    Test.assertEqual(familleDeMemoire(null), FAMILLE_VOILE);
    Test.assertEqual(familleDeMemoire(0), FAMILLE_VOILE);
    Test.assertEqual(familleDeMemoire("velo"), FAMILLE_VOILE);
    Test.assertEqual(familleDeMemoire(40), FAMILLE_VELO);
    Test.assertEqual(familleDeMemoire(7), FAMILLE_SURF);
    return true;
}

// Le second niveau : sans activités reçues, « OK » sur une famille va droit à la suite (essaiOuverture) ; avec elles, il
// ouvre leur liste, la première ou la dernière utilisée en évidence ; le bouton du bas à droite y ramène aux familles, et
// de « Prêt » à la liste. Les activités reçues sont remises à vide.
(:test)
function essaiActivitesRecues(logger as Logger) as Boolean {
    var garde = (Application has :Storage) ? Application.Storage.getValue(CLE_DERNIERE_ACTIVITE) : null;
    if (Application has :Storage) {
        Application.Storage.deleteValue(CLE_DERNIERE_ACTIVITE);
    }
    activitesRecues = { FAMILLE_VOILE => [1, 2, 3] as Array<Number>, FAMILLE_A_PIED => [25] as Array<Number> } as Dictionary<Number, Array<Number>>;
    var e = new Enregistreur();
    var o = e.ouverture;
    Test.assert(!o.revenirAuxFamilles(e));
    o.validerSport(e);
    var premiere = e.activite;
    var phaseListe = o.phase;
    var choix = o.choix(e);
    o.changerSport(e, -1);
    var voisine = e.activite;
    o.validerSport(e);
    var phaseBoussole = o.phase;
    o.valider(e, 240);
    var revenu = o.revenirAuSport(e);
    var phaseRevenue = o.phase;
    var remonte = o.revenirAuxFamilles(e);
    var familleRevenue = e.activite;
    // La dernière utilisée, gardée en mémoire : le kite ; au lancement, sa famille.
    var derniere = 2;
    if (Application has :Storage) {
        Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, 2);
        var f = new Enregistreur();
        Test.assertEqual(f.activite, FAMILLE_VOILE);
        f.ouverture.validerSport(f);
        derniere = f.activite;
        Application.Storage.deleteValue(CLE_DERNIERE_ACTIVITE);
    }
    // À pied, une activité que la table ne connaît pas : « Prêt » sans boussole, sous son code.
    o.changerSport(e, 1);
    o.validerSport(e);
    o.validerSport(e);
    var phaseAPied = o.phase;
    var codeAPied = e.activiteCourante().code;
    activitesRecues = {} as Dictionary<Number, Array<Number>>;
    if (garde != null) {
        Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, garde as Application.PropertyValueType);
    }
    Test.assert(phaseListe == :activite && premiere == 1 && choix.size() == 3);
    Test.assertEqual(voisine, 3);
    Test.assert(phaseBoussole == :vent);
    Test.assert(revenu && phaseRevenue == :activite);
    Test.assert(remonte && familleRevenue == FAMILLE_VOILE);
    Test.assertEqual(derniere, 2);
    Test.assert(phaseAPied == :pret && codeAPied == 25);
    return true;
}

// Les huit activités de Gtracker, que Tracker sait lire : leurs codes (fixés, uniques), ce qui dépend du vent, ce que
// saisit la boussole, rangement chez Garmin, logos (tous distincts) ; rangs voisins en boucle.
(:test)
function essaiActivites(logger as Logger) as Boolean {
    var table = [] as Array<Activite>;
    for (var code = 1; code <= 8; code++) {
        table.add(activiteDeCode(code));
    }
    for (var i = 0; i < table.size(); i++) {
        Test.assertEqual(table[i].code, i + 1);
        for (var j = 0; j < i; j++) {
            Test.assert(table[j].code != table[i].code);
        }
        // Les trois premières sont de vent.
        Test.assert(table[i].avecVent() == (i < 3));
    }
    // Les cinq sans vent saisissent les vagues : surf, paddle, paddle foil et surf foil à la boussole de l'ouverture, le
    // pumping au menu seulement.
    Test.assert(table[3].saisie == :vagues && table[4].saisie == :vagues && table[5].saisie == :vagues && table[7].saisie == :vagues);
    Test.assert(table[6].saisie == :vaguesAuMenu);
    for (var i = 0; i < table.size(); i++) {
        Test.assert(table[i].saisitDirection());
        Test.assert(table[i].boussoleALOuverture() == (i != 6));
    }
    // Logos : chaque activité a le sien dans chaque encre, tous distincts (le paddle foil n'emprunte pas celui du
    // paddle) ; rien pour un code inconnu.
    var vus = [] as Array<ResourceId>;
    for (var i = 0; i < table.size(); i++) {
        for (var encre = 0; encre < 2; encre++) {
            var id = ressourceLogo(table[i].code, encre == 1);
            Test.assert(id != null);
            if (id != null) {
                for (var k = 0; k < vus.size(); k++) {
                    Test.assert(vus[k] != id);
                }
                vus.add(id);
            }
        }
    }
    Test.assert(ressourceLogo(0, false) == null && ressourceLogo(11, true) == null);
    Test.assertEqual(rangVoisin(0, 1, 5), 1);
    Test.assertEqual(rangVoisin(4, 1, 5), 0);
    Test.assertEqual(rangVoisin(0, -1, 5), 4);
    Test.assert(sportGarmin(table[0].rangement) == Activity.SPORT_WINDSURFING);
    Test.assert(sportGarmin(table[2].rangement) == Activity.SPORT_WINDSURFING);
    if (Activity has :SPORT_KITESURFING) {
        Test.assert(sportGarmin(table[1].rangement) == Activity.SPORT_KITESURFING);
    }
    if (Activity has :SPORT_SURFING) {
        Test.assert(sportGarmin(table[3].rangement) == Activity.SPORT_SURFING);
        Test.assert(sportGarmin(table[6].rangement) == Activity.SPORT_SURFING);
        Test.assert(sportGarmin(table[7].rangement) == Activity.SPORT_SURFING);
    }
    if (Activity has :SPORT_STAND_UP_PADDLEBOARDING) {
        Test.assert(sportGarmin(table[4].rangement) == Activity.SPORT_STAND_UP_PADDLEBOARDING);
        Test.assert(sportGarmin(table[5].rangement) == Activity.SPORT_STAND_UP_PADDLEBOARDING);
    }
    return true;
}

// La famille Surf : « Sport », la boussole des vagues, « Prêt » ; le vent retenu pour la voile choisie avant est oublié,
// et ni bords ni VMG : « Général » seul ; le menu s'ouvre sur « Vagues ». « sans vagues » les laisse inconnues. À pied, à
// vélo et en entraînement : « Prêt » sans boussole ni direction, le menu sur « Retour », le bas droit sans effet en
// session. Le pumping, qui ne saisit les vagues qu'au menu : « Prêt » sans boussole, mais son menu porte « Vagues » ; une
// direction saisie par le menu y vaut comme en surf (« Effacer les vagues », la direction écrite au champ). Revenue à la
// voile, la boussole du vent revient, les vagues oubliées, et avec le vent « VMG » et les lignes de la direction.
(:test)
function essaiOuvertureSansVent(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.activite = FAMILLE_VOILE;
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vent);
    e.ouverture.valider(e, 240);
    Test.assert(e.voile.ventConnu());
    Test.assert(e.directionSaisie() == 240);
    Test.assert(e.ouverture.revenirAuSport(e));
    for (var i = 0; i < 3; i++) {
        e.ouverture.changerSport(e, 1);
    }
    Test.assertEqual(e.activiteCourante().code, FAMILLE_SURF);
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vagues);
    Test.assert(!e.voile.ventConnu() && e.directionSaisie() == null);
    e.ouverture.valider(e, 120);
    Test.assert(e.ouverture.phase == :pret);
    Test.assert(e.directionSaisie() == 120 && e.directionVaguesDeg == 120);
    Test.assert(!e.voile.ventConnu());
    Test.assert(!e.activiteCourante().avecVent() && e.activiteCourante().saisitDirection());
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, e.activiteCourante().saisitDirection(), e.directionSaisie() != null), [:direction, :effacerDirection, :quitter] as Array<Symbol>);
    var ecrans = ecransOfferts(e.activiteCourante());
    Test.assert(ecrans.size() == 1 && ecrans[0].nom() == :vitesse);
    // « sans vagues » : inconnues, le menu sans la ligne qui les efface.
    Test.assert(e.ouverture.revenirAuSport(e));
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vagues);
    e.ouverture.sansDirection(e);
    Test.assert(e.ouverture.phase == :pret && e.directionSaisie() == null);
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, e.activiteCourante().saisitDirection(), e.directionSaisie() != null), [:direction, :enregistrer, :supprimer] as Array<Symbol>);
    // Les familles à terre, après les vagues du 120 du surf : « Prêt » directement, la direction du surf oubliée, rien à
    // saisir, ni au menu ni au bas droit ; une direction donnée quand même est ignorée.
    var terre = [FAMILLE_ENTRAINEMENT, FAMILLE_A_PIED, FAMILLE_VELO] as Array<Number>;
    for (var i = 0; i < terre.size(); i++) {
        Test.assert(e.ouverture.revenirAuSport(e));
        e.activite = FAMILLE_SURF;
        e.ouverture.validerSport(e);
        e.ouverture.valider(e, 120);
        Test.assert(e.ouverture.revenirAuSport(e));
        e.activite = terre[i];
        e.ouverture.validerSport(e);
        Test.assert(e.ouverture.phase == :pret);
        Test.assert(e.directionSaisie() == null && e.directionVaguesDeg == null && !e.voile.ventConnu());
        e.saisirDirection(90);
        Test.assert(e.directionSaisie() == null && e.directionVaguesDeg == null && !e.voile.ventConnu());
        var saisit = e.activiteCourante().saisitDirection();
        Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, saisit, false), [:retour, :quitter] as Array<Symbol>);
        Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, saisit, false), [:retour, :enregistrer, :supprimer] as Array<Symbol>);
        Test.assert(basDroitEnSession(EN_COURS, saisit) == null);
        ecrans = ecransOfferts(e.activiteCourante());
        Test.assert(ecrans.size() == 1 && ecrans[0].nom() == :vitesse);
    }
    // Le pumping, après les vagues du 90 du surf : « Prêt » directement, sans direction, le menu sur « Vagues ».
    Test.assert(e.ouverture.revenirAuSport(e));
    e.activite = FAMILLE_SURF;
    e.ouverture.validerSport(e);
    e.ouverture.valider(e, 90);
    Test.assert(e.ouverture.revenirAuSport(e));
    e.activite = 7;
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :pret);
    Test.assert(e.directionSaisie() == null && e.directionVaguesDeg == null && !e.voile.ventConnu());
    Test.assert(e.activiteCourante().saisitDirection() && !e.activiteCourante().boussoleALOuverture());
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, e.activiteCourante().saisitDirection(), e.directionSaisie() != null), [:direction, :quitter] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, e.activiteCourante().saisitDirection(), e.directionSaisie() != null), [:direction, :enregistrer, :supprimer] as Array<Symbol>);
    // Les vagues saisies par le menu du pumping (la fonction qu'appelle son « OK ») : connues comme en surf, le champ
    // des vagues les écrit (directionSaisie), le vent reste inconnu, « Général » seul.
    e.saisirDirection(240);
    Test.assert(e.directionSaisie() == 240 && e.directionVaguesDeg == 240 && !e.voile.ventConnu());
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, e.activiteCourante().saisitDirection(), e.directionSaisie() != null), [:direction, :effacerDirection, :enregistrer, :supprimer] as Array<Symbol>);
    ecrans = ecransOfferts(e.activiteCourante());
    Test.assert(ecrans.size() == 1 && ecrans[0].nom() == :vitesse);
    e.effacerDirection();
    Test.assert(e.directionSaisie() == null);
    // Retour à la voile : la boussole, le vent, « VMG ».
    Test.assert(e.ouverture.revenirAuSport(e));
    Test.assert(e.ouverture.revenirAuxFamilles(e));
    Test.assertEqual(e.activite, FAMILLE_SURF);
    for (var i = 0; i < 2; i++) {
        e.ouverture.changerSport(e, 1);
    }
    Test.assertEqual(e.activiteCourante().code, FAMILLE_VOILE);
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vent);
    e.ouverture.valider(e, 200);
    Test.assert(e.voile.directionVentDeg == 200 && e.directionSaisie() == 200 && e.directionVaguesDeg == null);
    ecrans = ecransOfferts(e.activiteCourante());
    Test.assert(ecrans.size() >= 2 && ecrans[0].nom() == :vitesse && ecrans[1].nom() == :vent);
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, e.activiteCourante().saisitDirection(), true), [:direction, :effacerDirection, :quitter] as Array<Symbol>);
    // De la voile au surf, les vagues validées en dernier : le vent est oublié, la VMG ne lit plus rien.
    Test.assert(e.ouverture.revenirAuSport(e));
    e.ouverture.changerSport(e, -1);
    e.ouverture.changerSport(e, -1);
    Test.assertEqual(e.activiteCourante().code, FAMILLE_SURF);
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vagues);
    e.ouverture.valider(e, 300);
    Test.assert(e.directionSaisie() == 300 && e.voile.directionVentDeg == null && e.voile.origineVent == null);
    return true;
}

// Le vent et les vagues gardés à part dans la mémoire de l'application : la boussole de chacun repart de sa dernière
// direction validée, jamais de celle de l'autre ; une direction effacée reste en mémoire. Les textes de la direction
// suivent la saisie de l'activité.
(:test)
function essaiMemoireVentEtVagues(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.activite = FAMILLE_SURF;
    Test.assertEqual(e.activiteCourante().texte(TEXTE_NOM), Rez.Strings.MenuVagues);
    Test.assertEqual(e.activiteCourante().texte(TEXTE_EFFACER), Rez.Strings.EffacerVagues);
    Test.assertEqual(activiteDeCode(FAMILLE_VOILE).texte(TEXTE_SANS), Rez.Strings.SansVent);
    if (!(Application has :Storage)) {
        return true;
    }
    var ventGarde = Application.Storage.getValue(CLE_DERNIER_VENT);
    var vaguesGardees = Application.Storage.getValue(CLE_DERNIERES_VAGUES);
    e.saisirDirection(250);
    e.activite = FAMILLE_VOILE;
    e.saisirDirection(30);
    Test.assert(e.derniereDirection() == 30);
    e.activite = 8;
    Test.assert(e.derniereDirection() == 250);
    e.effacerDirection();
    Test.assert(e.derniereDirection() == 250 && e.directionSaisie() == null);
    // Le pumping, qui saisit les vagues au menu seulement, partage leur mémoire et leurs textes.
    e.activite = 7;
    Test.assert(e.derniereDirection() == 250);
    Test.assertEqual(e.activiteCourante().texte(TEXTE_NOM), Rez.Strings.MenuVagues);
    Test.assertEqual(e.activiteCourante().texte(TEXTE_SANS), Rez.Strings.SansVagues);
    e.saisirDirection(90);
    Test.assert(e.directionSaisie() == 90 && e.derniereDirection() == 90);
    e.activite = FAMILLE_VOILE;
    Test.assert(e.derniereDirection() == 30);
    var lus = [Application.Storage.getValue(CLE_DERNIER_VENT), Application.Storage.getValue(CLE_DERNIERES_VAGUES)] as Array<Application.PropertyValueType>;
    // La mémoire d'avant l'essai est remise.
    var cles = [CLE_DERNIER_VENT, CLE_DERNIERES_VAGUES] as Array<String>;
    var gardes = [ventGarde, vaguesGardees] as Array<Application.PropertyValueType>;
    for (var i = 0; i < 2; i++) {
        if (gardes[i] != null) {
            Application.Storage.setValue(cles[i], gardes[i]);
        } else {
            Application.Storage.deleteValue(cles[i]);
        }
    }
    Test.assert(lus[0] == 30 && lus[1] == 90);
    return true;
}

// Sans vent, ni bords ni VMG ne sont calculés : la distance et le max des dernières secondes restent, le max montré
// est celui des dernières secondes. À une et à cinq positions par seconde.
(:test)
function essaiMesuresSansVent(logger as Logger) as Boolean {
    var cadences = [1, 5] as Array<Number>;
    for (var c = 0; c < cadences.size(); c++) {
        var p = new Planche(cadences[c], 0.0f);
        p.mesures = new Mesures(false);
        p.partir(8.0f);
        p.naviguer(120.0f, 45.0f, 45.0f, 8.0f);
        p.naviguer(6.0f, 45.0f, 315.0f, 4.0f);
        p.naviguer(90.0f, 315.0f, 315.0f, 7.0f);
        var m = p.mesures;
        Test.assert(m.bords == null && m.vmg == null);
        Planche.verifierProche(logger, "distance sans vent", m.distanceM, 120.0f * 8.0f + 6.0f * 4.0f + 90.0f * 7.0f, 1.0f);
        var max = maxAMontrer(m.bords, m.maxRecent(p.date()));
        Test.assert(max[0] == :recent);
        Planche.verifierProche(logger, "max sans vent", max[1], 7.0f, 0.01f);
    }
    return true;
}

// L'ouverture : « Sport », la boussole du vent, puis « Prêt » ; « OK » retient le vent, « sans vent » le laisse
// inconnu ; de « Prêt », le retour à « Sport » garde la famille choisie, et une nouvelle validation repasse par la
// boussole ; la famille choisie arrive jusqu'aux options de la session ; rien ne change une fois la session partie. Le
// sens du glissement suit celui du parcours.
(:test)
function essaiOuverture(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.activite = FAMILLE_VOILE;
    Test.assert(e.ouverture.phase == :famille);
    // La sélection en boucle, sur « Sport » seulement.
    e.ouverture.changerSport(e, -1);
    Test.assertEqual(e.activite, FAMILLE_ENTRAINEMENT);
    e.ouverture.changerSport(e, 1);
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vent && !e.ouverture.enArriere);
    e.ouverture.changerSport(e, 1);
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    e.ouverture.valider(e, 240);
    Test.assert(e.ouverture.phase == :pret && !e.ouverture.enArriere);
    Test.assert(e.voile.ventConnu() && e.voile.directionVentDeg == 240);
    e.ouverture.changerSport(e, 1);
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    // Retour à « Sport » : la famille en cours de choix reste en évidence ; de nouveau la boussole, « sans vent ».
    Test.assert(e.ouverture.revenirAuSport(e));
    Test.assert(e.ouverture.phase == :famille && e.ouverture.enArriere);
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    Test.assert(!e.ouverture.revenirAuSport(e) && !e.ouverture.revenirAuxFamilles(e));
    e.ouverture.validerSport(e);
    Test.assert(e.ouverture.phase == :vent && !e.ouverture.enArriere);
    e.ouverture.sansDirection(e);
    Test.assert(e.ouverture.phase == :pret);
    Test.assert(!e.voile.ventConnu());
    var options = e.optionsDeSession();
    Test.assert(options[:sport] == sportGarmin(:voile));
    Test.assertEqual(options[:name] as String, WatchUi.loadResource(Rez.Strings.FamilleVoile) as String);
    // Session partie : plus de retour à « Sport », la famille ne change plus.
    e.etat = EN_COURS;
    Test.assert(!e.ouverture.revenirAuSport(e));
    Test.assert(e.ouverture.phase == :pret);
    e.ouverture.changerSport(e, 1);
    Test.assertEqual(e.activite, FAMILLE_VOILE);
    return true;
}

// La sélection de départ de « Sport » : la famille de la dernière session, gardée en mémoire par son code ou celui de
// son activité ; la voile sans mémoire.
(:test)
function essaiSportDeMemoire(logger as Logger) as Boolean {
    if (!(Application has :Storage)) {
        return true;
    }
    var gardee = Application.Storage.getValue(CLE_DERNIERE_ACTIVITE);
    Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, FAMILLE_VELO);
    var e = new Enregistreur();
    Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, 7);
    var p = new Enregistreur();
    Application.Storage.deleteValue(CLE_DERNIERE_ACTIVITE);
    var f = new Enregistreur();
    if (gardee != null) {
        Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, gardee as Application.PropertyValueType);
    }
    Test.assertEqual(e.activiteCourante().code, FAMILLE_VELO);
    Test.assert(e.ouverture.phase == :famille);
    Test.assertEqual(p.activiteCourante().code, FAMILLE_SURF);
    Test.assertEqual(f.activiteCourante().code, FAMILLE_VOILE);
    return true;
}

// Pendant le glissement vers l'écran suivant, la montre redessine l'ancienne liste alors que le choix en cours n'y est
// plus (plantage du 25/12, bas droit de la liste de l'entraînement) : elle garde ses lignes. Des activités aux familles,
// des familles aux activités, et une session lancée par le téléphone.
(:test)
function essaiAncienneListeRedessinee(logger as Logger) as Boolean {
    if (!(Graphics has :createBufferedBitmap)) {
        return true;
    }
    var image = Graphics.createBufferedBitmap({:width => 120, :height => 120}).get() as Graphics.BufferedBitmap;
    var dc = image.getDc();
    var garde = activitesRecues;
    var gardeFiches = fichesRecues;
    retenirActivites([["run-intervals", "Fractionné à pied", 80, 0xD93636], ["bike-intervals", "Fractionné vélo", 81, 0x67AC6C]]);
    var e = new Enregistreur();
    var palette = new Palette();
    e.activite = FAMILLE_ENTRAINEMENT;
    var familles = new SportVue(e, palette);
    familles.onUpdate(dc);
    e.ouverture.validerSport(e);
    var phase = e.ouverture.phase;
    familles.onUpdate(dc);
    var liste = new SportVue(e, palette);
    liste.onUpdate(dc);
    var remonte = e.ouverture.revenirAuxFamilles(e);
    liste.onUpdate(dc);
    // Une liste jamais dessinée avant que le choix la quitte.
    e.ouverture.validerSport(e);
    var neuve = new SportVue(e, palette);
    e.activite = FAMILLE_VELO;
    neuve.onUpdate(dc);
    activitesRecues = garde;
    fichesRecues = gardeFiches;
    Test.assert(phase == :activite && remonte);
    return true;
}

// Bouton tenu pendant la saisie : rien avant le délai (l'appui court ne fait qu'un pas), 5° par battement de 200 ms
// jusqu'à 2 s, 10° ensuite ; bouclage à 360° dans les deux sens ; un demi-tour en moins de cinq secondes.
(:test)
function essaiDefilement(logger as Logger) as Boolean {
    Test.assertEqual(pasDeDefilement(0), 0);
    Test.assertEqual(pasDeDefilement(DEFILEMENT_DELAI_MS - 1), 0);
    Test.assertEqual(pasDeDefilement(DEFILEMENT_DELAI_MS), 5);
    Test.assertEqual(pasDeDefilement(DEFILEMENT_RAPIDE_MS - 1), 5);
    Test.assertEqual(pasDeDefilement(DEFILEMENT_RAPIDE_MS), 10);
    // Un appui tenu : le pas de l'enfoncement, puis un battement toutes les BOUSSOLE_PERIODE_MS, jusqu'au demi-tour
    // parcouru (les pas de 10° peuvent finir à 5° de la cible : un appui court la règle).
    var parcouru = PAS_SAISIE_VENT_DEG;
    var tenue = 0;
    while (parcouru < 180 && tenue < 20000) {
        tenue += BOUSSOLE_PERIODE_MS;
        parcouru += pasDeDefilement(tenue);
    }
    if (tenue > 5000) {
        logger.error("demi-tour en " + tenue + " ms");
    }
    Test.assert(tenue <= 5000);
    // Les valeurs restent des multiples de 5°.
    Test.assertEqual(pasDeDefilement(2600) % 5, 0);
    return true;
}

// Le bouton du bas à gauche tenu ne fait qu'un pas (−5°), la montre prenant ce bouton tenu pour elle ; celui du milieu
// tenu défile, et un appui bref sur le bas pendant ce temps retire un pas sans couper le défilement. La boussole passe
// par 360° vers le haut.
(:test)
function essaiBasTenuUnPas(logger as Logger) as Boolean {
    var vue = new SaisieDirectionVue("Vent", null, "", "annuler", 240, new Palette());
    var boutons = new SaisieVentBoutons(new Enregistreur(), vue, false);
    var bas = new WatchUi.KeyEvent(WatchUi.KEY_DOWN, WatchUi.PRESS_TYPE_DOWN);
    Test.assert(boutons.onKeyPressed(bas));
    Test.assertEqual(vue.degres, 235);
    var debut = System.getTimer();
    vue.avancer(debut + DEFILEMENT_DELAI_MS + 100, null);
    vue.avancer(debut + DEFILEMENT_RAPIDE_MS + 100, null);
    Test.assertEqual(vue.degres, 235);
    Test.assert(boutons.onKeyReleased(bas));
    // Le milieu tenu.
    var milieu = new WatchUi.KeyEvent(WatchUi.KEY_UP, WatchUi.PRESS_TYPE_DOWN);
    Test.assert(boutons.onKeyPressed(milieu));
    Test.assertEqual(vue.degres, 240);
    debut = System.getTimer();
    vue.avancer(debut + DEFILEMENT_DELAI_MS + 100, null);
    Test.assertEqual(vue.degres, 245);
    boutons.onKeyPressed(bas);
    boutons.onKeyReleased(bas);
    Test.assertEqual(vue.degres, 240);
    vue.avancer(debut + DEFILEMENT_DELAI_MS + 300, null);
    Test.assertEqual(vue.degres, 245);
    // Relâché : plus rien.
    Test.assert(boutons.onKeyReleased(milieu));
    vue.avancer(debut + DEFILEMENT_DELAI_MS + 500, null);
    Test.assertEqual(vue.degres, 245);
    // Passage par 360°, vers le haut.
    vue.degres = 355;
    boutons.appuyer(1);
    Test.assertEqual(vue.degres, 0);
    debut = System.getTimer();
    vue.avancer(debut + DEFILEMENT_DELAI_MS + 100, null);
    Test.assertEqual(vue.degres, 5);
    boutons.relacher();
    return true;
}

// La boussole de la saisie : nord en haut, montre tournée d'un quart de tour, passage par 360°, boussole absente. La
// flèche a sa queue du côté d'où vient le vent et sa pointe à l'opposé, placées par rapport au nord dessiné.
(:test)
function essaiBoussoleSaisie(logger as Logger) as Boolean {
    // Nord en haut (haut de la montre au nord) : vent du 240, queue à 240° de l'écran, pointe à 60°.
    Planche.verifierProche(logger, "nord en haut", angleSurEcran(0.0f, 0.0f), 0.0f, 0.001f);
    var f = flecheDeDirection(240, 0.0f);
    Planche.verifierProche(logger, "queue", f[0], 240.0f, 0.001f);
    Planche.verifierProche(logger, "pointe", f[1], 60.0f, 0.001f);
    // Montre tournée d'un quart de tour vers l'est : le nord passe à gauche (270°), tout tourne de -90°.
    Planche.verifierProche(logger, "nord à gauche", angleSurEcran(0.0f, 90.0f), 270.0f, 0.001f);
    f = flecheDeDirection(240, 90.0f);
    Planche.verifierProche(logger, "queue tournée", f[0], 150.0f, 0.001f);
    Planche.verifierProche(logger, "pointe tournée", f[1], 330.0f, 0.001f);
    // La queue reste à 240° du nord dessiné, dans le sens des aiguilles d'une montre.
    Planche.verifierProche(logger, "queue depuis le nord", normaliserAngle(f[0] - angleSurEcran(0.0f, 90.0f)), 240.0f, 0.001f);
    // Passage par 360° : montre au 350, vent du 10 : queue à 20°, nord à 10° ; montre au 10, vent du 5 : queue à 355°.
    Planche.verifierProche(logger, "par 360 (queue)", flecheDeDirection(10, 350.0f)[0], 20.0f, 0.001f);
    Planche.verifierProche(logger, "par 360 (nord)", angleSurEcran(0.0f, 350.0f), 10.0f, 0.001f);
    Planche.verifierProche(logger, "par 360 (arrière)", flecheDeDirection(5, 10.0f)[0], 355.0f, 0.001f);
    Planche.verifierProche(logger, "pointe par 360", flecheDeDirection(200, 0.0f)[1], 20.0f, 0.001f);
    // Boussole absente : nord fixe en haut.
    Planche.verifierProche(logger, "sans boussole (nord)", angleSurEcran(0.0f, null), 0.0f, 0.001f);
    Planche.verifierProche(logger, "sans boussole (queue)", flecheDeDirection(240, null)[0], 240.0f, 0.001f);
    Planche.verifierProche(logger, "normaliser", normaliserAngle(-370.0f), 350.0f, 0.001f);
    return true;
}

// Les lignes du menu de l'application selon le moment, l'activité et sa direction : pour une activité qui saisit le
// vent ou les vagues, la direction d'abord ; sinon « Retour » en tête ; puis « Quitter » avant le départ,
// « Enregistrer » et « Supprimer » en session comme en pause ; jamais « Reprendre ».
(:test)
function essaiLignesDuMenu(logger as Logger) as Boolean {
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, true, false), [:direction, :quitter] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, true, true), [:direction, :effacerDirection, :quitter] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, true, false), [:direction, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, true, true), [:direction, :effacerDirection, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_PAUSE, true, true), [:direction, :effacerDirection, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_PAUSE, true, false), [:direction, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(AVANT_DEPART, false, false), [:retour, :quitter] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_COURS, false, true), [:retour, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenu(EN_PAUSE, false, false), [:retour, :enregistrer, :supprimer] as Array<Symbol>);
    return true;
}

// Le bas droit une fois la session partie, d'après la table des activités : en session en cours, la saisie de la
// direction, celle de la ligne « Vent » ou « Vagues » du menu, pour la voile (le vent), le surf (les vagues) et le
// pumping (les vagues, qu'il ne saisit qu'au menu) ; en pause, le menu, pour toutes ; rien en session pour une famille
// qui ne saisit rien, ni avant le départ (« Prêt » revient d'abord à « Sport »). La saisie validée ne touche pas à la
// session, qui continue.
(:test)
function essaiBasDroitEnSession(logger as Logger) as Boolean {
    var e = new Enregistreur();
    var codes = [FAMILLE_VOILE, FAMILLE_SURF, 7] as Array<Number>;
    var saisies = [:vent, :vagues, :vaguesAuMenu] as Array<Symbol>;
    for (var i = 0; i < codes.size(); i++) {
        e.activite = codes[i];
        var activite = e.activiteCourante();
        Test.assert(activite.saisie == saisies[i]);
        Test.assert(basDroitEnSession(EN_COURS, activite.saisitDirection()) == :direction);
        Test.assert(basDroitEnSession(EN_PAUSE, activite.saisitDirection()) == :menu);
        Test.assert(basDroitEnSession(AVANT_DEPART, activite.saisitDirection()) == null);
        // « OK » de la saisie : la direction retenue, la session toujours en cours.
        e.etat = EN_COURS;
        e.saisirDirection(200 + 10 * i);
        Test.assert(e.etat == EN_COURS && e.directionSaisie() == 200 + 10 * i);
        e.etat = AVANT_DEPART;
    }
    // Les familles à terre : rien en session, le menu en pause.
    Test.assert(basDroitEnSession(EN_COURS, activiteDeCode(FAMILLE_A_PIED).saisitDirection()) == null);
    Test.assert(basDroitEnSession(EN_PAUSE, activiteDeCode(FAMILLE_A_PIED).saisitDirection()) == :menu);
    return true;
}


// « Enregistrer » choisi pendant que la session tourne : elle s'arrête d'abord (en pause, chronomètre et fenêtres
// arrêtés), puis, gardée par la montre, elle est oubliée et l'application se ferme. Refusée : elle reste gardée, en
// pause, « Non enregistrée » au bandeau, et l'on peut réessayer. Les essais n'ont pas de session de la montre : la
// suite est donnée telle quelle (finirEnregistrement), et la fermeture n'est pas lancée.
(:test)
function essaiEnregistrerEnSession(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.quitterALaFin = false;
    e.etat = EN_COURS;
    e.arreter();
    Test.assert(e.etat == EN_PAUSE && !e.fermeture);
    e.finirEnregistrement(true);
    Test.assert(e.etat == AVANT_DEPART && e.fermeture && !e.sessionGardee());
    Test.assertEqual(e.message, WatchUi.loadResource(Rez.Strings.SessionEnregistree) as String);
    // Refus depuis la session en cours : en pause, rien d'annoncé comme enregistré, le menu rouvert efface le message.
    var r = new Enregistreur();
    r.quitterALaFin = false;
    r.etat = EN_COURS;
    r.arreter();
    r.finirEnregistrement(false);
    Test.assert(r.etat == EN_PAUSE && !r.fermeture);
    Test.assertEqual(r.message, WatchUi.loadResource(Rez.Strings.EnregistrementRefuse) as String);
    Planche.verifierLignes(logger, lignesDuMenu(r.etat, true, false), [:direction, :enregistrer, :supprimer] as Array<Symbol>);
    // Arrêter une session déjà en pause ou pas commencée ne change rien.
    r.arreter();
    Test.assert(r.etat == EN_PAUSE);
    var p = new Enregistreur();
    p.arreter();
    Test.assert(p.etat == AVANT_DEPART);
    // Le nouvel essai réussit : l'application se ferme.
    r.enregistrer();
    Test.assert(r.etat == AVANT_DEPART && r.fermeture);
    return true;
}

// « Supprimer » (après confirmation), depuis la session en cours comme depuis la pause : la session est oubliée et
// l'application se ferme.
(:test)
function essaiSupprimer(logger as Logger) as Boolean {
    var etats = [EN_COURS, EN_PAUSE] as Array<EtatSession>;
    for (var i = 0; i < etats.size(); i++) {
        var e = new Enregistreur();
        e.quitterALaFin = false;
        e.etat = etats[i];
        e.supprimer();
        Test.assert(e.etat == AVANT_DEPART && e.fermeture && !e.sessionGardee());
        Test.assertEqual(e.message, WatchUi.loadResource(Rez.Strings.SessionSupprimee) as String);
    }
    return true;
}

// Le message d'un refus d'enregistrement ne survit ni à une reprise, ni à une nouvelle pause, ni au menu rouvert.
(:test)
function essaiMessageEfface(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.etat = EN_PAUSE;
    e.message = "Non enregistrée";
    e.reprendre();
    Test.assert(e.message == null && e.etat == EN_COURS);
    e.message = "Non enregistrée";
    e.mettreEnPause();
    Test.assert(e.message == null && e.etat == EN_PAUSE);
    e.message = "Non enregistrée";
    e.effacerMessage();
    Test.assert(e.message == null);
    return true;
}

// Distance entre deux positions : un degré de latitude vaut 111,19 km sur la sphère de l'application.
(:test)
function essaiHaversine(logger as Logger) as Boolean {
    var unDegre = Math.PI / 180.0d;
    Planche.verifierProche(logger, "degré", distanceEntre(0.0d, 0.0d, unDegre, 0.0d), 111194.9d, 1.0d);
    Planche.verifierProche(logger, "nul", distanceEntre(0.5d, 0.5d, 0.5d, 0.5d), 0.0d, 0.001d);
    return true;
}

// Le battement de la seconde ne demande un dessin que si aucune position ne l'a fait depuis le précédent, et jamais sur
// « Sport » ni sur la boussole.
(:test)
function essaiDessinALaSeconde(logger as Logger) as Boolean {
    Test.assert(dessinALaSeconde(false, false));
    Test.assert(!dessinALaSeconde(false, true));
    Test.assert(!dessinALaSeconde(true, false));
    Test.assert(!dessinALaSeconde(true, true));
    return true;
}

// La boussole ne se redessine que si quelque chose a changé : le premier affichage, le cap lu d'au moins 1° (à travers
// 360° compris, et la boussole qui apparaît ou disparaît), la valeur saisie, un bouton tenu qui fait défiler ; rien
// avant le délai du défilement, ni après sa fin.
(:test)
function essaiBoussoleRedessin(logger as Logger) as Boolean {
    Test.assert(!capChange(0.0f, 0.9f) && capChange(0.0f, 1.0f) && capChange(10.0f, 8.5f));
    Test.assert(!capChange(359.6f, 0.4f) && capChange(359.5f, 0.6f));
    Test.assert(!capChange(null, null) && capChange(null, 0.0f) && capChange(0.0f, null));
    var vue = new SaisieDirectionVue("Vent", null, "d'où", "annuler", 240, new Palette());
    var t = System.getTimer();
    Test.assert(vue.avancer(t, 0.0f));
    vue.retenirDessin(0.0f);
    Test.assert(!vue.avancer(t + 200, 0.0f));
    Test.assert(!vue.avancer(t + 400, 0.5f));
    Test.assert(vue.avancer(t + 600, 1.5f));
    vue.retenirDessin(1.5f);
    // Valeur changée par un bouton (appui court).
    vue.degres = 245;
    Test.assert(vue.avancer(t + 800, 1.5f));
    vue.retenirDessin(1.5f);
    // Bouton tenu : rien avant le délai, un pas par battement ensuite ; relâché, plus rien.
    vue.commencerTenue();
    var debut = System.getTimer();
    Test.assert(!vue.avancer(debut + DEFILEMENT_DELAI_MS - 200, 1.5f));
    Test.assert(vue.avancer(debut + DEFILEMENT_DELAI_MS + 100, 1.5f));
    Test.assertEqual(vue.degres, 250);
    vue.retenirDessin(1.5f);
    vue.arreterTenue();
    Test.assert(!vue.avancer(debut + DEFILEMENT_DELAI_MS + 300, 1.5f));
    Test.assertEqual(vue.degres, 250);
    // Relâchement perdu : arrêt après DEFILEMENT_MAX_MS tenu.
    vue.commencerTenue();
    debut = System.getTimer();
    Test.assert(!vue.avancer(debut + DEFILEMENT_MAX_MS + 300, 1.5f));
    Test.assertEqual(vue.degres, 250);
    return true;
}

// voileCourante ne refait son calcul qu'avec une entrée nouvelle (position, pause, reprise, vent saisi ou effacé) ;
// entre-temps, elle rend le dernier résultat. Un chiffre posé à la main dans ce résultat le montre : il reste tant que
// rien n'est reçu, il est remplacé à la première entrée nouvelle.
(:test)
function essaiVoileSansRecalcul(logger as Logger) as Boolean {
    var e = new Enregistreur();
    e.activite = FAMILLE_VOILE;
    e.saisirDirection(240);
    // Une session partie, sans session de la montre ; vers le nord à 7 m/s, par l'entrée du GPS.
    e.mesures = new Mesures(true);
    e.etat = EN_COURS;
    var t0 = Time.now().value();
    var k = 0;
    for (; k < 20; k++) {
        e.recevoirPosition(t0 + k, 7.0f, 0.8d + k * 1.1e-6d, 0.1d, 0.0f, Position.QUALITY_GOOD);
    }
    var v = e.voileCourante();
    Test.assert(v.vmgMs != null && v.angleAuVentDeg != null);
    var marque = -99.0f;
    v.vmgMs = marque;
    Test.assert(e.voileCourante().vmgMs == marque);
    Test.assert(e.voileCourante().vmgMs == marque);
    e.recevoirPosition(t0 + k, 7.0f, 0.8d + k * 1.1e-6d, 0.1d, 0.0f, Position.QUALITY_GOOD);
    Test.assert(e.voileCourante().vmgMs != marque);
    v.vmgMs = marque;
    e.arreter();
    Test.assert(e.voileCourante().vmgMs != marque);
    v.vmgMs = marque;
    Test.assert(e.voileCourante().vmgMs == marque);
    e.reprendre();
    Test.assert(e.voileCourante().vmgMs != marque);
    v.vmgMs = marque;
    e.saisirDirection(200);
    Test.assert(e.voileCourante().vmgMs != marque);
    v.vmgMs = marque;
    e.effacerDirection();
    Test.assert(e.voileCourante().vmgMs != marque);
    return true;
}

// Le max de « Général » : celui du dernier bord fini sans relire les dernières secondes, sinon celui-ci.
(:test)
function essaiMaxAMontrerMaintenant(logger as Logger) as Boolean {
    var e = new Enregistreur();
    var p = new Planche(1, 0.0f);
    e.mesures = p.mesures;
    e.etat = EN_COURS;
    p.partir(8.0f);
    p.naviguer(60.0f, 90.0f, 90.0f, 8.0f);
    Test.assert(e.maxAMontrerMaintenant()[0] == :recent);
    p.pause(300.0f, 6.0f);
    var max = e.maxAMontrerMaintenant();
    Test.assert(max[0] == :bord);
    Planche.verifierProche(logger, "max du bord fini", max[1], 8.0f, 0.01f);
    return true;
}

// Envoi de la fréquence au téléphone : un message à la fois, repos après un échec, message perdu oublié, horloge reculée.
(:test)
function essaiCadenceEnvoi(logger as Logger) as Boolean {
    var c = new CadenceEnvoi();
    Test.assert(c.peutPartir(1000));
    c.parti(1000);
    Test.assert(!c.peutPartir(1001));
    c.rendu(true, 1001);
    Test.assert(c.peutPartir(1001));
    c.parti(1002);
    c.rendu(false, 1003);
    Test.assert(!c.peutPartir(1012));
    Test.assert(c.peutPartir(1013));
    Test.assert(c.peutPartir(500));
    c.parti(2000);
    Test.assert(!c.peutPartir(2000 + ENVOI_FC_PERDU_S - 1));
    Test.assert(c.peutPartir(2000 + ENVOI_FC_PERDU_S));
    Test.assert(c.peutPartir(1900));
    return true;
}

// Un lot de mouvements fait toujours 25 valeurs de 16 bits : complété, coupé, borné sans jamais valoir « absente ».
(:test)
function essaiLotDeMouvements(logger as Logger) as Boolean {
    var vide = lotDeMouvements(null);
    Test.assertEqual(vide.size(), MOUVEMENTS_HZ);
    Test.assertEqual(vide[0], ACCEL_ABSENTE);
    var court = lotDeMouvements([12, -40000, 40000] as Array<Number>);
    Test.assertEqual(court.size(), MOUVEMENTS_HZ);
    Test.assertEqual(court[0], 12);
    Test.assertEqual(court[1], -ACCEL_MAX);
    Test.assertEqual(court[2], ACCEL_MAX);
    Test.assertEqual(court[3], ACCEL_ABSENTE);
    var long = new [30] as Array<Number>;
    for (var i = 0; i < 30; i++) {
        long[i] = i;
    }
    Test.assertEqual(lotDeMouvements(long).size(), MOUVEMENTS_HZ);
    Test.assertEqual(lotDeMouvements(long)[24], 24);
    return true;
}

// --- Le timer de fractionné : les mêmes cas que src/recording/intervalTimer.test.ts, 3 × 30 s / 20 s. ---

(:test)
function essaiPhasesDuTimer(logger as Logger) as Boolean {
    var blocs = [[1, 3, 30, 20]] as Array<Array<Number>>;
    // Départ 3 s, puis travail et repos, sans repos après la dernière : 133 s.
    Test.assertEqual(dureeSeance(blocs), 133000);
    var attendues = [
        [0, PHASE_DEPART, 1, 3000], [2999, PHASE_DEPART, 1, 3000], [3000, PHASE_TRAVAIL, 1, 33000], [33000, PHASE_REPOS, 1, 53000],
        [53000, PHASE_TRAVAIL, 2, 83000], [102999, PHASE_REPOS, 2, 103000], [103000, PHASE_TRAVAIL, 3, 133000]
    ] as Array<Array<Number>>;
    for (var i = 0; i < attendues.size(); i++) {
        var a = attendues[i];
        var phase = phaseA(blocs, a[0]);
        Test.assert(phase != null && phase.sorte == a[1] && phase.rep == a[2] && phase.finMs == a[3]);
    }
    Test.assert(phaseA(blocs, 133000) == null);
    // Bloc libre, puis deux blocs de séries, le second sans repos.
    var pyramide = [[0, 0, 600], [1, 2, 30, 30], [1, 2, 60, 0]] as Array<Array<Number>>;
    var libre = phaseA(pyramide, 3000);
    Test.assert(libre != null && libre.sorte == PHASE_LIBRE && libre.finMs == 603000);
    var seconde = phaseA(pyramide, 603000 + 90000 + 60000);
    Test.assert(seconde != null && seconde.sorte == PHASE_TRAVAIL && seconde.rep == 2 && seconde.serie == 2 && seconde.series == 2);
    return true;
}

(:test)
function essaiCommandesDuTimer(logger as Logger) as Boolean {
    var c = new CourseTimer(1000000000000l, "", [[1, 3, 30, 20]] as Array<Array<Number>>);
    c.calculer(10000);
    Test.assert(c.etat == TIMER_COURT && c.ecouleMs == 10000);
    // Sans objet : reprendre un timer qui court.
    Test.assert(!c.commander(CMD_REPRENDRE, 10000));
    // La pause gèle, « passer » en pause attend la reprise.
    Test.assert(c.commander(CMD_PAUSE, 10000));
    c.calculer(40000);
    Test.assert(c.etat == TIMER_PAUSE && c.ecouleMs == 10000);
    Test.assert(c.commander(CMD_PASSER, 41000));
    Test.assertEqual(c.ecouleMs, 33000);
    Test.assert(c.commander(CMD_REPRENDRE, 50000));
    c.calculer(55000);
    Test.assertEqual(c.ecouleMs, 38000);
    Test.assert(c.commander(CMD_ARRETER, 60000));
    Test.assert(c.etat == TIMER_ARRETE && !c.commander(CMD_PASSER, 61000));
    // Laissé à lui-même, il finit.
    var seul = new CourseTimer(1000000000000l, "", [[1, 3, 30, 20]] as Array<Array<Number>>);
    seul.calculer(500000);
    Test.assert(seul.etat == TIMER_FINI && seul.ecouleMs == 133000);
    return true;
}

// Deux appareils qui s'échangent leurs commandes arrivent au même état, quel que soit l'ordre, et sans doublon.
(:test)
function essaiFusionDuTimer(logger as Logger) as Boolean {
    var montre = new CourseTimer(1l, "", [[1, 3, 30, 20]] as Array<Array<Number>>);
    var telephone = new CourseTimer(1l, "", [[1, 3, 30, 20]] as Array<Array<Number>>);
    montre.fusionner([CMD_PAUSE, 10000, CMD_REPRENDRE, 20000] as Array<Number>);
    telephone.fusionner([CMD_PASSER, 15000] as Array<Number>);
    Test.assert(montre.fusionner(telephone.commandes) && telephone.fusionner(montre.commandes));
    Test.assert(!montre.fusionner(telephone.commandes) && montre.commandes.size() == 6);
    montre.calculer(30000);
    telephone.calculer(30000);
    Test.assert(montre.ecouleMs == telephone.ecouleMs && montre.commandes[2] == CMD_PASSER);
    return true;
}

(:test)
function essaiSuiviDuTimer(logger as Logger) as Boolean {
    var s = new SuiviTimer();
    s.horloge.lireMontre(Time.now().value(), System.getTimer());
    s.retenirSeances([["A", [[1, 3, 30, 20]]], ["abîmée", [[1, 0, 30, 20]]], ["sans série", [[0, 0, 60]]], 12]);
    Test.assert(s.seances.size() == 1 && !s.actif());
    s.lancer(s.seances[0]);
    var c = s.course as CourseTimer;
    Test.assert(s.actif() && s.aDire);
    // Le téléphone le redit tel quel : il le connaît, plus rien à dire, et ce n'est pas un timer neuf.
    Test.assert(!s.recevoir(c.departMs + 0, "A", c.blocs, [] as Array<Number>, null) && !s.aDire);
    // Une commande d'ici qu'il ne connaît pas encore reste à dire.
    Test.assert(s.commander(CMD_PAUSE) && s.aDire);
    s.recevoir(c.departMs + 0, "A", c.blocs, [] as Array<Number>, null);
    Test.assert(s.aDire);
    // Un timer plus ancien est ignoré ; un plus récent prend la place ; un déjà fini, non.
    Test.assert(!s.recevoir(c.departMs - 5000, "B", c.blocs, [] as Array<Number>, null) && s.course == c);
    Test.assert(!s.recevoir(c.departMs + 1, "B", c.blocs, [CMD_ARRETER, 0] as Array<Number>, null) && s.course == c);
    Test.assert(s.recevoir(c.departMs + 10, "B", c.blocs, [] as Array<Number>, null) && !s.aDire && s.actif());
    s.taire();
    return true;
}

// La pause de l'enregistrement : la plus récente fait foi, la reprise à date égale ; une pause d'ici passe toujours après
// la dernière connue ; un message d'avant ce partage, ou abîmé, n'en dit rien.
(:test)
function essaiPauseEnregistrement(logger as Logger) as Boolean {
    var vide = [] as Array<Number>;
    var pause = [CMD_PAUSE, 5000] as Array<Number>;
    var reprise = [CMD_REPRENDRE, 5000] as Array<Number>;
    Test.assert(pausePlusRecente(pause, vide) && !pausePlusRecente(vide, pause) && !pausePlusRecente(pause, pause));
    Test.assert(pausePlusRecente(reprise, pause) && !pausePlusRecente(pause, reprise));
    var c = new CourseTimer(1l, "", [[1, 3, 30, 20]] as Array<Array<Number>>);
    Test.assert(c.recevoirPause(pause) && !c.recevoirPause(pause) && !c.recevoirPause([CMD_REPRENDRE, 4000] as Array<Number>));
    c.noterPause(CMD_REPRENDRE, 4500);
    Test.assert(c.pauseEnr[0] == CMD_REPRENDRE && c.pauseEnr[1] == 5001 && c.commandes.size() == 0);
    Test.assert(lirePause(null) == null && lirePause([0]) == null && lirePause([2, 1]) == null && lirePause([0, -1]) == null);
    Test.assert((lirePause([]) as Array<Number>).size() == 0 && (lirePause([0, 12]) as Array<Number>)[1] == 12);
    return true;
}

// Ce que fait le haut droit, ce que propose le milieu gauche et ce que dit le signe, pour tous les états.
(:test)
function essaiChoixDePause(logger as Logger) as Boolean {
    // Sans timer : démarrer et reprendre tout de suite ; seule la pause d'une session en cours se demande, puis se confirme.
    Test.assert(actionHautDroit(false, false, false, false, false) == :direct && actionHautDroit(false, true, false, false, false) == :direct);
    Test.assert(actionHautDroit(false, false, false, true, false) == :choisir && actionHautDroit(false, false, true, true, false) == :confirmer);
    // Une session que la montre n'enregistre pas : un appui la relance, la question ouverte ou non.
    Test.assert(actionHautDroit(false, false, false, true, true) == :relancer && actionHautDroit(false, false, true, true, true) == :relancer);
    // Avec un timer, rien ne dépend de la session d'ici, qu'elle tourne, qu'elle manque ou qu'elle soit perdue.
    for (var i = 0; i < 3; i++) {
        var enCours = i > 0;
        var perdu = i == 2;
        Test.assert(actionHautDroit(true, false, false, enCours, perdu) == :choisir && actionHautDroit(true, false, true, enCours, perdu) == :pauseTimer);
        Test.assert(actionHautDroit(true, true, false, enCours, perdu) == :reprendre && actionHautDroit(true, true, true, enCours, perdu) == :reprendre);
    }
    Test.assert(choixMilieuGauche(true, ENR_AUCUN) == :tout && choixMilieuGauche(false, ENR_COURS) == :tout);
    Test.assert(choixMilieuGauche(false, ENR_AUCUN) == :ici);
    Test.assert(signeEnregistrement(EN_COURS, true, ENR_PAUSE) == :enregistre && signeEnregistrement(EN_PAUSE, false, ENR_COURS) == :pause);
    Test.assert(signeEnregistrement(AVANT_DEPART, false, ENR_COURS) == :tel && signeEnregistrement(AVANT_DEPART, false, ENR_PAUSE) == :telPause);
    Test.assert(signeEnregistrement(AVANT_DEPART, false, ENR_AUCUN) == :non);
    // Une session que la montre a arrêtée d'elle-même ne se dit pas en cours.
    Test.assert(signeEnregistrement(EN_COURS, false, ENR_AUCUN) == :non);
    return true;
}

// --- La pause en deux appuis, dans tous les sports (élément 385). ---

// Le choix, seul : sans timer, son délai et les rebonds ; pendant un timer, ouvert tant qu'on n'a pas choisi ; le timer qui
// finit ou qui part le ferme ; l'horloge qui recule.
(:test)
function essaiChoixSeul(logger as Logger) as Boolean {
    var c = new ChoixPause();
    Test.assert(!c.ouvert(0, false) && !c.ouvert(0, true));
    // Confirmé une seconde après ; à quatre secondes pile, refermé, et il le reste.
    c.ouvrir(10000, false);
    Test.assert(c.ouvert(10000, false) && c.ouvert(11000, false) && c.confirmer(11000));
    Test.assert(c.ouvert(10000 + CHOIX_PAUSE_MS - 1, false) && !c.ouvert(10000 + CHOIX_PAUSE_MS, false) && !c.ouvert(10001, false));
    // Une rafale ne confirme pas, un vrai second appui si ; les appuis ignorés ne prolongent pas l'attente.
    c.ouvrir(0, false);
    Test.assert(!c.confirmer(200) && !c.confirmer(400) && c.ouvert(400, false) && c.confirmer(800));
    c.ouvrir(0, false);
    Test.assert(!c.confirmer(REBOND_MS - 1) && !c.ouvert(CHOIX_PAUSE_MS, false));
    c.ouvrir(0, false);
    Test.assert(c.confirmer(REBOND_MS));
    // Pendant un timer, pas de délai ; le timer fini, ou parti entre-temps, il se ferme.
    c.ouvrir(0, true);
    Test.assert(c.ouvert(10 * CHOIX_PAUSE_MS, true) && !c.ouvert(10 * CHOIX_PAUSE_MS, false) && !c.ouvert(1, true));
    c.ouvrir(0, false);
    Test.assert(!c.ouvert(1000, true) && !c.ouvert(1000, false));
    // L'horloge recule (le compteur de la montre fait son tour) : refermé.
    c.ouvrir(5000, false);
    Test.assert(!c.ouvert(1000, false));
    return true;
}

// La vue des essais : les vrais boutons et les vrais écrans, dessinés hors de la montre, et le temps qui passe entre deux
// appuis.
(:test)
class VueEssai extends TrackerVue {

    var boutons as TrackerBoutons or Null = null;

    function initialize(enregistreur as Enregistreur) {
        TrackerVue.initialize(enregistreur);
        boutons = new TrackerBoutons(enregistreur, self);
    }

    function touche(cle as WatchUi.Key) as Boolean {
        return (boutons as TrackerBoutons).onKey(new WatchUi.KeyEvent(cle, WatchUi.PRESS_TYPE_ACTION));
    }

    function nombre() as Number {
        return ecrans().size();
    }

    function ecran() as Ecran {
        return ecrans()[_indice];
    }

    // La question ouverte par le haut droit, comme si elle datait de ms millisecondes.
    function demanderIlYA(ms as Number) as Void {
        fermerChoix();
        touche(WatchUi.KEY_ENTER);
        choix.ouvrir(System.getTimer() - ms, false);
    }

    // Un dessin, et si l'écran montré a posé la question.
    function pose(dc as Dc) as Boolean {
        onUpdate(dc);
        return ecran().pauseDemandee;
    }
}

// Toutes les activités de la table, et une reçue du téléphone, sur chacun de leurs écrans, « Timer » compris une fois le
// timer arrêté : un appui demande sans rien arrêter, sans second appui le même écran revient, un second met en pause, un
// seul reprend.
(:test)
function essaiPauseDeTousLesSports(logger as Logger) as Boolean {
    var gardeRecues = activitesRecues;
    var gardeFiches = fichesRecues;
    retenirActivites([["a-trail", "Trail", 20, 0xF0504A]]);
    var codes = ([] as Array<Number>).addAll(FAMILLES);
    codes.addAll([1, 2, 3, 4, 5, 6, 7, 8, CODE_BATEAU, CODE_FRACTIONNE_VELO, CODE_RECUES] as Array<Number>);
    var reglages = System.getDeviceSettings();
    var image = Graphics.createBufferedBitmap({ :width => reglages.screenWidth, :height => reglages.screenHeight }).get() as Graphics.BufferedBitmap;
    var dc = image.getDc();
    var haut = WatchUi.KEY_ENTER;
    var vus = 0;
    var bien = true;
    for (var tour = 0; tour < 2; tour++) {
        var e = new EnregistreurEssai();
        if (tour == 1) {
            // Arrêté avant la session et tenu pour dit : les appuis l'enverraient sinon par la vraie liaison, où le simulateur
            // se fige.
            e.timer.retenirSeances([["A", [[1, 3, 30, 20]]]]);
            e.timer.lancer(e.timer.seances[0]);
            e.timer.commander(CMD_ARRETER);
            e.timer.taire();
            e.timer.aDire = false;
        }
        var vue = new VueEssai(e);
        for (var i = 0; i < codes.size(); i++) {
            e.activite = codes[i];
            e.etat = EN_COURS;
            var nombre = vue.nombre();
            for (var k = 0; k < nombre; k++) {
                var ecran = vue.ecran();
                bien = bien && !vue.pose(dc);
                // Un appui : la question, la session toujours en cours ; un rebond n'y change rien.
                bien = bien && vue.touche(haut) && vue.choixMontre() && vue.pose(dc) && e.etat == EN_COURS && e.enregistreVraiment();
                bien = bien && vue.touche(haut) && vue.choixMontre() && e.etat == EN_COURS;
                // Quatre secondes sans second appui : le même écran, sans la question.
                vue.demanderIlYA(CHOIX_PAUSE_MS);
                bien = bien && !vue.pose(dc) && vue.ecran() == ecran && e.etat == EN_COURS && e.enregistreVraiment();
                // Le second appui met en pause, un seul reprend.
                vue.demanderIlYA(1000);
                bien = bien && e.etat == EN_COURS && vue.touche(haut) && e.etat == EN_PAUSE && !vue.pose(dc);
                bien = bien && vue.touche(haut) && e.etat == EN_COURS && !vue.pose(dc) && vue.ecran() == ecran;
                if (!bien) {
                    logger.error("activité " + codes[i] + ", écran " + k + ", tour " + tour);
                    Test.assert(false);
                }
                vus += 1;
                vue.ecranSuivant();
            }
        }
    }
    activitesRecues = gardeRecues;
    fichesRecues = gardeFiches;
    logger.debug(codes.size() + " activités, " + vus + " écrans");
    return true;
}

// Pendant l'attente, la session reçoit ses positions ; une fois en pause, non.
(:test)
function essaiEnregistreEnAttendant(logger as Logger) as Boolean {
    var e = new EnregistreurEssai();
    var vue = new VueEssai(e);
    var mesures = new Mesures(false);
    e.mesures = mesures;
    e.etat = EN_COURS;
    vue.touche(WatchUi.KEY_ENTER);
    var t0 = Time.now().value();
    for (var k = 0; k < 4; k++) {
        e.recevoirPosition(t0 + k, 5.0f, 0.8d + k * 7.85e-7d, 0.1d, 0.0f, Position.QUALITY_GOOD);
    }
    Test.assert(vue.choixMontre());
    Planche.verifierProche(logger, "distance pendant l'attente", mesures.distanceM, 15.0f, 1.0f);
    vue.demanderIlYA(1000);
    vue.touche(WatchUi.KEY_ENTER);
    e.recevoirPosition(t0 + 5, 5.0f, 0.8d + 5 * 7.85e-7d, 0.1d, 0.0f, Position.QUALITY_GOOD);
    Test.assert(e.etat == EN_PAUSE);
    Planche.verifierProche(logger, "distance en pause", mesures.distanceM, 15.0f, 1.0f);
    return true;
}

// Ce qui referme la question : tout autre bouton que la lumière, une pause venue d'ailleurs, la fin de la session, un
// timer. Aucun de ces chemins ne demande deux appuis.
(:test)
function essaiDemandeAnnulee(logger as Logger) as Boolean {
    var e = new EnregistreurEssai();
    e.activite = FAMILLE_VOILE;
    e.etat = EN_COURS;
    var vue = new VueEssai(e);
    vue.demanderIlYA(1000);
    Test.assert(!vue.touche(WatchUi.KEY_LIGHT) && vue.choixMontre());
    // Le bas droit la referme sans ouvrir la saisie du vent, le même écran dessous.
    var ecran = vue.ecran();
    Test.assert(vue.touche(WatchUi.KEY_ESC) && !vue.choixMontre() && e.etat == EN_COURS && vue.ecran() == ecran);
    // Les boutons de gauche la referment et changent d'écran.
    vue.demanderIlYA(1000);
    Test.assert(vue.touche(WatchUi.KEY_DOWN) && !vue.choixMontre() && vue.ecran() != ecran);
    vue.demanderIlYA(1000);
    Test.assert(vue.touche(WatchUi.KEY_UP) && !vue.choixMontre() && vue.ecran() == ecran && e.etat == EN_COURS);
    // L'appui suivant redemande : il ne met pas en pause.
    Test.assert(vue.touche(WatchUi.KEY_ENTER) && e.etat == EN_COURS && vue.choixMontre());
    // Une pause faite par ailleurs, puis la reprise : d'un seul appui.
    vue.demanderIlYA(1000);
    e.mettreEnPause();
    Test.assert(!vue.choixMontre());
    Test.assert(vue.touche(WatchUi.KEY_ENTER) && e.etat == EN_COURS && !vue.choixMontre());
    // « Enregistrer » et « Supprimer » finissent la session d'un seul choix, la question posée ou non.
    vue.demanderIlYA(1000);
    choisirDansMenu(e, :enregistrer);
    Test.assert(e.fermeture && e.etat == AVANT_DEPART && !vue.choixMontre());
    var s = new EnregistreurEssai();
    s.etat = EN_COURS;
    var vueS = new VueEssai(s);
    vueS.demanderIlYA(1000);
    s.supprimer();
    Test.assert(s.fermeture && !vueS.choixMontre());
    return true;
}

// L'écran de choix d'un timer se comporte comme avant : aucun délai, un second appui met le timer seul en pause, même tout
// de suite ; fini pendant qu'il est ouvert, le haut droit redemande au lieu de mettre la session en pause.
(:test)
function essaiChoixPendantUnTimer(logger as Logger) as Boolean {
    var t = EnregistreurEssai.enTimer();
    var vue = new VueEssai(t);
    var c = t.timer.course as CourseTimer;
    // La question posée avant que le timer parte ne devient pas l'écran de choix.
    vue.choix.ouvrir(System.getTimer(), false);
    Test.assert(!vue.choixMontre());
    vue.touche(WatchUi.KEY_ENTER);
    vue.choix.ouvrir(System.getTimer() - 10 * CHOIX_PAUSE_MS, true);
    Test.assert(vue.choixMontre() && c.etat == TIMER_COURT);
    // Le bas droit : retour, rien n'a changé.
    Test.assert(vue.touche(WatchUi.KEY_ESC) && !vue.choixMontre() && c.etat == TIMER_COURT && t.etat == EN_COURS);
    // Le timer fini, l'écran de choix ouvert.
    vue.touche(WatchUi.KEY_ENTER);
    t.timer.commander(CMD_ARRETER);
    Test.assert(!vue.choixMontre());
    vue.touche(WatchUi.KEY_ENTER);
    Test.assert(t.etat == EN_COURS && vue.choixMontre());
    t.timer.taire();
    return true;
}

// Le menu pendant un timer : « Tout mettre en pause » en tête quand il reste de quoi, jamais de retour depuis l'écran de
// choix, « Passer » et « Arrêter » directement sans session.
(:test)
function essaiMenuPendantUnTimer(logger as Logger) as Boolean {
    var pret = lignesDuMenu(AVANT_DEPART, false, false);
    var aPied = lignesDuMenu(EN_COURS, false, false);
    var voile = lignesDuMenu(EN_COURS, true, false);
    Planche.verifierLignes(logger, lignesDuMenuTimer(pret, AVANT_DEPART, true, false), [:passer, :arreterTimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenuTimer(pret, AVANT_DEPART, false, true), [:tout, :retour, :passer, :arreterTimer, :quitter] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenuTimer(aPied, EN_COURS, true, false), [:timer, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenuTimer(voile, EN_COURS, true, false), [:direction, :timer, :enregistrer, :supprimer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenuTimer(aPied, EN_COURS, false, true), [:tout, :retour, :enregistrer, :supprimer, :timer] as Array<Symbol>);
    Planche.verifierLignes(logger, lignesDuMenuTimer(aPied, EN_PAUSE, false, false), [:retour, :enregistrer, :supprimer, :timer] as Array<Symbol>);
    return true;
}

(:test)
function essaiHorloge(logger as Logger) as Boolean {
    var h = new Horloge();
    // Vraie heure : compteur + 100 000 400 ms ; la montre n'en dit que la seconde.
    h.lireMontre(100000, 100);
    h.lireMontre(100001, 650);
    Test.assert(h.maintenant(1000) == 100001350l);
    // Le téléphone répond : demande partie à 1 000, réponse à 1 600, son heure au milieu ; une réponse plus lente ne compte pas.
    h.lireTelephone(100001700l, 1000, 1600);
    Test.assert(h.maintenant(1300) == 100001700l);
    h.lireTelephone(999999999l, 2000, 5000);
    h.lireMontre(500000, 2000);
    Test.assert(h.maintenant(1300) == 100001700l);
    return true;
}

(:test)
function essaiMessagesDuTelephone(logger as Logger) as Boolean {
    Test.assert(lireInstant([1700000000, 250]) == 1700000000250l && lireInstant([1700000000]) == null && lireInstant(["a", 1]) == null);
    Test.assert(lireBlocs("a") == null && lireBlocs([]) == null && lireBlocs([[1, 100, 30, 20]]) == null && lireBlocs([[1, 3, 30, 20]]) != null);
    Test.assert(lireCommandes([0]) == null && lireCommandes([4, 1]) == null && lireCommandes([0, -1]) == null && lireCommandes([]) != null);
    Test.assertEqual(formaterReste(59001), "1:00");
    Test.assertEqual(formaterReste(3661000), "1:01:01");
    return true;
}

// Les activités du téléphone : leur nom, leur couleur et leur identifiant, le code de leur sorte dans le fichier.
(:test)
function essaiActivitesDuTelephone(logger as Logger) as Boolean {
    var gardeRecues = activitesRecues;
    var gardeFiches = fichesRecues;
    retenirActivites([["a-trail", "Trail", 20, 0xF0504A], ["abîmée"], ["bike-intervals", "Fractionné vélo", 81, 0xC07243], ["wingfoil", "Voile", 9, 0x2F6FD6]]);
    var trail = activiteDeCode(CODE_RECUES);
    var velo = activiteDeCode(CODE_RECUES + 1);
    var aPied = activitesDe(FAMILLE_A_PIED);
    var entrainement = activitesDe(FAMILLE_ENTRAINEMENT);
    var trouve = codeDeId("wingfoil");
    var inconnu = codeDeId("a-moth");
    // Une activité lancée au téléphone sans être de la liste s'y ajoute ; déjà là, elle garde son code.
    var ajoute = ajouterRecue(["a-moth", "Moth", 9, 0x123456] as FicheRecue);
    var deja = ajouterRecue(["a-trail", "Trail", 20, 0xF0504A] as FicheRecue);
    var e = new Enregistreur();
    e.activite = CODE_RECUES;
    var options = e.optionsDeSession();
    activitesRecues = gardeRecues;
    fichesRecues = gardeFiches;
    Test.assert(trail.nomAffiche().equals("Trail") && trail.codeFit == 20 && trail.couleur == 0xF0504A && "a-trail".equals(trail.id));
    Test.assert(velo.rangement == :velo && velo.codeFit == 81);
    Test.assert(aPied.size() == 1 && entrainement.size() == 1 && trouve == CODE_RECUES + 2 && inconnu == null);
    Test.assert(ajoute == CODE_RECUES + 3 && deja == CODE_RECUES);
    Test.assertEqual(options[:name] as String, "Trail");
    Test.assertEqual(activiteDeCode(FAMILLE_VELO).couleur, 0x34823C);
    return true;
}

// La liaison des essais : elle retient le dernier message au lieu de l'envoyer. Avec une heure donnée (heureS), le
// téléphone est à portée et le temps avance à la main (apres).
(:test)
class LiaisonEssai extends Liaison {
    var parti as Dictionary or Null = null;
    var heureS as Number or Null = null;
    var portee as Boolean = true;

    function initialize(enregistreur as Enregistreur) {
        Liaison.initialize(enregistreur);
    }

    function heure() as Number {
        var s = heureS;
        return s != null ? s : Liaison.heure();
    }

    function aPortee() as Boolean {
        return heureS != null ? portee : Liaison.aPortee();
    }

    // Le message parti après ces secondes, le précédent rendu par la montre ; null si rien ne part.
    function apres(secondes as Number) as Dictionary or Null {
        heureS = heure() + secondes;
        onComplete();
        parti = null;
        envoyer(null);
        return parti;
    }

    // Vrai si un bonjour part, à cette demande et cette version des listes.
    function bonjour(secondes as Number, q as Number, v as Number) as Boolean {
        var m = apres(secondes);
        return m != null && "h".equals(m["t"]) && m["q"] == q && m["v"] == v;
    }

    // L'heure du téléphone, en réponse au dernier bonjour.
    function rendreLHeure() as Void {
        recevoir({ "t" => "h", "m" => System.getTimer(), "i" => [1700000000, 0] });
    }

    function transmettre(message as Dictionary) as Void {
        parti = message;
    }
}

// L'enregistreur des essais : sans session de la montre, il compte les départs demandés par le téléphone et dit
// enregistrer quand il est en cours.
(:test)
class EnregistreurEssai extends Enregistreur {
    var departs as Number = 0;

    function initialize() {
        Enregistreur.initialize();
        quitterALaFin = false;
        timer.horloge.lireMontre(Time.now().value(), System.getTimer());
    }

    function enregistreVraiment() as Boolean {
        return etat == EN_COURS;
    }

    function demarrerAvecLeTelephone(fiche as FicheRecue or Null) as Void {
        departs += 1;
        etat = EN_COURS;
        relierAuTimer();
    }

    // Une session en cours et un timer lancé ici, dit au téléphone et connu de lui.
    static function enTimer() as EnregistreurEssai {
        return armer(new EnregistreurEssai());
    }

    static function armer(e as EnregistreurEssai) as EnregistreurEssai {
        e.etat = EN_COURS;
        e.timer.retenirSeances([["A", [[1, 3, 30, 20]]]]);
        e.timer.lancer(e.timer.seances[0]);
        e.relierAuTimer();
        e.timer.aDire = false;
        return e;
    }

    // Un message du timer de cet enregistreur, tel que le téléphone l'enverrait : le reste en plus de sa forme d'avant.
    static function duTelephone(e as Enregistreur, commandes as Array<Number>, plus as Dictionary) as Dictionary {
        var c = e.timer.course as CourseTimer;
        var m = {
            "t" => "tm", "i" => [(c.departMs / 1000).toNumber(), (c.departMs % 1000).toNumber()], "n" => "A",
            "w" => [[1, 3, 30, 20]], "c" => commandes, "r" => 1, "e" => 0
        } as Dictionary;
        var cles = plus.keys();
        for (var i = 0; i < cles.size(); i++) {
            m.put(cles[i], plus[cles[i]]);
        }
        return m;
    }
}

// --- La montre qui n'enregistre pas (élément 387). ---

// La surveillance, seule : un retard de quatre secondes ne fait rien ; les essais à 5, 10, 15 puis 45 secondes ; l'alerte
// après deux signes ; trois rappels ; l'horloge qui recule.
(:test)
function essaiSurveillance(logger as Logger) as Boolean {
    var s = new Surveillance();
    s.repartir(1000, false);
    for (var ms = 1000; ms <= 5000; ms += 1000) {
        Test.assert(s.voir(ms, false) == :rien);
    }
    Test.assert(s.voir(5500, true) == :rien && !s.alerte);
    // Une panne en route : chaque relance est acceptée, sans effet.
    var essais = [] as Array<Number>;
    var alertes = [] as Array<Number>;
    for (var k = 0; k <= 200; k++) {
        if (s.voir(10000 + k * 1000, false) == :relancer) {
            essais.add(k);
            if (s.essayer(10000 + k * 1000, true, false) == :alerter) {
                alertes.add(k);
            }
            Test.assert(s.alerte == (k >= 10));
        }
    }
    Planche.verifierSuite(logger, essais, [5, 10, 15, 45, 75, 105, 135, 165, 195] as Array<Number>);
    Planche.verifierSuite(logger, alertes, [10, 45, 75, 105] as Array<Number>);
    Test.assert(s.voir(300000, true) == :retablie && !s.alerte && s.voir(301000, true) == :rien);
    // Relancée du premier coup : rien à dire, et la panne suivante repart de zéro.
    Test.assert(s.voir(400000, false) == :rien && s.voir(405000, false) == :relancer);
    Test.assert(s.essayer(405000, true, true) == :rien && s.voir(406000, false) == :rien && s.voir(410999, false) == :rien);
    Test.assert(s.voir(411000, false) == :relancer);
    // Refusée : l'alerte tout de suite.
    Test.assert(s.essayer(411000, false, false) == :alerter && s.alerte);
    s.oublier();
    // Un départ refusé : l'essai à la seconde suivante ; accepté, le départ se dit enfin ; refusé encore, l'alerte.
    s.repartir(0, true);
    Test.assert(!s.alerte && s.voir(999, false) == :rien && s.voir(1000, false) == :relancer && s.essayer(1000, true, false) == :rien);
    Test.assert(s.voir(2000, true) == :retablie);
    s.repartir(0, true);
    Test.assert(s.voir(1000, false) == :relancer && s.essayer(1000, false, false) == :alerter);
    // Un appui refusé pendant l'alerte la laisse ; accepté, il l'efface.
    s.repartir(2000, true);
    Test.assert(s.alerte);
    s.repartir(3000, false);
    Test.assert(!s.alerte);
    // L'horloge recule : l'attente repart, sans rester bloquée.
    Test.assert(s.voir(-50000, false) == :rien && s.voir(-46000, false) == :rien && s.voir(-45000, false) == :relancer);
    return true;
}

// Un enregistreur dont la montre obéit à l'essai : ce qu'elle enregistre, ce qu'elle répond à un départ, et ce qu'il en a
// fait. Le temps avance à la main (passer).
(:test)
class EnregistreurMuet extends EnregistreurEssai {
    // Ce que dit la montre ; si elle accepte un départ ; et si elle enregistre alors pour de bon.
    var enregistre as Boolean = false;
    var accepte as Boolean = false;
    var repart as Boolean = true;
    var essais as Number = 0;
    var vibrations as Number = 0;
    var alertes as Number = 0;
    hidden var _ms as Number = 0;

    function initialize() {
        EnregistreurEssai.initialize();
        recaler();
    }

    function enregistreVraiment() as Boolean {
        return enregistre;
    }

    // Il n'y a pas de session de la montre, mais tout doit se passer comme s'il y en avait une.
    function sessionGardee() as Boolean {
        return true;
    }

    hidden function lancerSession() as Boolean {
        essais += 1;
        enregistre = enregistre || (accepte && repart);
        return accepte;
    }

    function vibrer() as Void {
        vibrations += 1;
    }

    function vibrerAlerte() as Void {
        alertes += 1;
    }

    // Après un départ ou une reprise, datés par la montre elle-même.
    function recaler() as Void {
        _ms = System.getTimer();
    }

    function passer(secondes as Number) as Void {
        for (var i = 0; i < secondes; i++) {
            _ms += 1000;
            surveiller(_ms);
        }
    }

    // La montre cesse d'enregistrer et refuse de repartir : l'alerte est levée ; les comptes repartent de zéro.
    function tomber() as Void {
        enregistre = false;
        accepte = false;
        recaler();
        passer(6);
        essais = 0;
        alertes = 0;
        vibrations = 0;
    }

    static function enCours() as EnregistreurMuet {
        var e = new EnregistreurMuet();
        e.etat = EN_COURS;
        e.enregistre = true;
        return e;
    }
}

// Un départ que la montre refuse, par le vrai départ : en cours pour l'application, sans la vibration du départ ; l'alerte à
// l'essai suivant s'il est refusé aussi ; la vibration quand la session part enfin.
(:test)
function essaiDepartRefuse(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var bien = true;
    for (var tour = 0; tour < 2; tour++) {
        var e = new EnregistreurMuet();
        e.activite = FAMILLE_A_PIED;
        e.demarrerOuPause();
        e.recaler();
        bien = bien && e.etat == EN_COURS && e.essais == 1 && e.vibrations == 0 && !e.enregistrementPerdu();
        if (tour == 0) {
            e.passer(1);
            bien = bien && e.essais == 2 && e.enregistrementPerdu() && e.alertes == 1 && e.vibrations == 0 && e.etat == EN_COURS;
            e.accepte = true;
            e.passer(5);
        } else {
            // Partie à la seconde suivante, ou d'elle-même : aucune alerte.
            e.accepte = true;
            e.passer(1);
        }
        bien = bien && e.enregistreVraiment() && !e.enregistrementPerdu() && e.vibrations == 1 && e.alertes == 1 - tour;
        e.passer(60);
        bien = bien && e.essais == 3 - tour && e.vibrations == 1;
        e.supprimer();
    }
    // Un départ accepté, la montre quatre secondes en retard : vibration du départ, puis rien.
    var r = new EnregistreurMuet();
    r.activite = FAMILLE_A_PIED;
    r.accepte = true;
    r.repart = false;
    r.demarrerOuPause();
    r.recaler();
    r.passer(4);
    bien = bien && r.vibrations == 1 && !r.enregistrementPerdu() && r.ditEnregistrer();
    r.enregistre = true;
    r.passer(60);
    bien = bien && r.essais == 1 && r.alertes == 0 && r.vibrations == 1;
    r.supprimer();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Une reprise refusée, au haut droit comme par le timer : dite au même titre qu'un départ refusé.
(:test)
function essaiRepriseRefusee(logger as Logger) as Boolean {
    for (var tour = 0; tour < 2; tour++) {
        var e = EnregistreurMuet.enCours();
        if (tour == 1) {
            EnregistreurEssai.armer(e);
            e.toutMettreEnPause();
        } else {
            e.mettreEnPause();
        }
        e.enregistre = false;
        e.vibrations = 0;
        if (tour == 1) {
            e.toutReprendre();
        } else {
            e.demarrerOuPause();
        }
        e.recaler();
        Test.assert(e.etat == EN_COURS && e.essais == 1 && e.vibrations == 0 && !e.enregistrementPerdu());
        e.passer(1);
        Test.assert(e.essais == 2 && e.enregistrementPerdu() && e.alertes == 1 && e.etat == EN_COURS);
        e.accepte = true;
        e.passer(5);
        Test.assert(e.enregistreVraiment() && !e.enregistrementPerdu() && e.vibrations == 1 && e.alertes == 1);
        e.timer.taire();
    }
    return true;
}

// La montre arrête d'elle-même une session en cours : relancée sans rien dire si elle repart, sinon l'alerte, ses rappels,
// puis le silence, le bandeau restant ; l'état et ce qu'on en dit au téléphone ne parlent jamais de pause.
(:test)
function essaiPanneEnRoute(logger as Logger) as Boolean {
    var e = EnregistreurMuet.enCours();
    e.passer(30);
    Test.assert(e.essais == 0);
    e.enregistre = false;
    e.accepte = true;
    e.passer(5);
    Test.assert(e.essais == 0 && e.ditEnregistrer());
    e.passer(1);
    Test.assert(e.essais == 1 && e.enregistreVraiment() && e.alertes == 0 && e.vibrations == 0);
    // Acceptée sans effet : l'alerte au deuxième essai.
    e.enregistre = false;
    e.repart = false;
    e.passer(10);
    Test.assert(e.essais == 2 && !e.enregistrementPerdu());
    e.passer(1);
    Test.assert(e.essais == 3 && e.enregistrementPerdu() && e.alertes == 1);
    e.passer(600);
    Test.assert(e.essais > 20 && e.alertes == 1 + RAPPELS_ALERTE && e.enregistrementPerdu() && e.vibrations == 0);
    Test.assert(e.etat == EN_COURS && e.enregistrement() == ENR_AUCUN);
    e.repart = true;
    e.passer(30);
    Test.assert(e.enregistreVraiment() && !e.enregistrementPerdu() && e.vibrations == 1);
    return true;
}

// Le plus grave serait de relancer une session arrêtée exprès : une pause au poignet, au menu d'un timer ou au téléphone, un
// enregistrement refusé, une fin, une suppression, une fermeture, un écran d'avant le départ. Chacun part d'une session qui
// tourne, d'une panne pas encore dite, puis d'une alerte ; la montre accepterait de repartir.
(:test)
function essaiJamaisRelancee(logger as Logger) as Boolean {
    var cas = [:poignet, :tout, :telephone, :refusee, :enregistrer, :supprimer, :fermer, :avant] as Array<Symbol>;
    for (var i = 0; i < cas.size(); i++) {
        for (var depart = 0; depart < 3; depart++) {
            var e = EnregistreurMuet.enCours();
            var id = cas[i];
            if (id == :tout || id == :telephone) {
                EnregistreurEssai.armer(e);
            }
            if (depart == 1) {
                // Quatre secondes de panne : le premier essai est tout proche.
                e.enregistre = false;
                e.passer(5);
            } else if (depart == 2) {
                e.tomber();
            }
            Test.assert(e.essais == 0 && e.enregistrementPerdu() == (depart == 2));
            var attendu = EN_PAUSE as EtatSession;
            if (id == :poignet) {
                e.demarrerOuPause();
            } else if (id == :tout) {
                e.toutMettreEnPause();
            } else if (id == :telephone) {
                var liaison = new LiaisonEssai(e);
                var rien = [] as Array<Number>;
                liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, { "s" => [CMD_PAUSE, 40], "p" => ENR_PAUSE }));
            } else if (id == :refusee) {
                e.arreter();
                e.finirEnregistrement(false);
            } else if (id == :enregistrer) {
                e.enregistrer();
                attendu = AVANT_DEPART;
            } else if (id == :supprimer) {
                e.supprimer();
                attendu = AVANT_DEPART;
            } else if (id == :fermer) {
                // La montre ferme l'application en pleine session, sans passer par la pause.
                e.sauverAvantFermeture();
                attendu = EN_COURS;
            } else {
                e.etat = AVANT_DEPART;
                attendu = AVANT_DEPART;
            }
            e.enregistre = false;
            e.accepte = true;
            e.alertes = 0;
            e.passer(120);
            if (e.essais != 0 || e.alertes != 0 || e.etat != attendu || e.enregistreVraiment()) {
                logger.error("cas " + i + ", départ " + depart + ", essais " + e.essais + ", état " + e.etat);
                Test.assert(false);
            }
            // Reprise exprès, une pause repart d'un seul départ, et se surveille de nouveau.
            if (attendu == EN_PAUSE) {
                Test.assert(!e.enregistrementPerdu());
                if (id == :poignet || id == :refusee) {
                    e.demarrerOuPause();
                } else {
                    e.toutReprendre();
                }
                e.recaler();
                e.passer(60);
                Test.assert(e.essais == 1 && e.enregistreVraiment() && e.etat == EN_COURS && e.alertes == 0);
            }
            e.timer.taire();
        }
    }
    return true;
}

// Les écrans de données des essais : ils comptent les bandeaux « n'enregistre pas » qu'ils dessinent, et s'ils ont dit quel
// bouton relance.
(:test)
class BandeauxVus {
    static var nombre as Number = 0;
    static var aide as Boolean = false;

    static function noter(avecTimer as Boolean) as Void {
        nombre += 1;
        aide = !avecTimer;
    }
}

(:test)
class GeneralEssai extends EcranVitesse {
    function initialize() {
        EcranVitesse.initialize();
    }

    function dessinerNonEnregistre(dc as Dc, palette as Palette, g as Gabarit, avecTimer as Boolean) as Void {
        BandeauxVus.noter(avecTimer);
        EcranVitesse.dessinerNonEnregistre(dc, palette, g, avecTimer);
    }
}

(:test)
class VmgEssai extends EcranVent {
    function initialize() {
        EcranVent.initialize();
    }

    function dessinerNonEnregistre(dc as Dc, palette as Palette, g as Gabarit, avecTimer as Boolean) as Void {
        BandeauxVus.noter(avecTimer);
        EcranVent.dessinerNonEnregistre(dc, palette, g, avecTimer);
    }
}

(:test)
class PumpingEssai extends EcranPumping {
    function initialize() {
        EcranPumping.initialize();
    }

    function dessinerNonEnregistre(dc as Dc, palette as Palette, g as Gabarit, avecTimer as Boolean) as Void {
        BandeauxVus.noter(avecTimer);
        EcranPumping.dessinerNonEnregistre(dc, palette, g, avecTimer);
    }
}

(:test)
class TimerEssai extends EcranTimer {
    function initialize() {
        EcranTimer.initialize();
    }

    function dessinerNonEnregistre(dc as Dc, palette as Palette, g as Gabarit, avecTimer as Boolean) as Void {
        BandeauxVus.noter(avecTimer);
        EcranTimer.dessinerNonEnregistre(dc, palette, g, avecTimer);
    }
}

// Le bandeau sur chaque écran, à l'alerte seulement : ni pendant le retard d'un départ, ni en pause. GPS perdu, il passe
// devant. Pendant un timer, « Timer » garde son décompte, dont le signe dit la même chose, et les autres n'offrent pas de
// relancer.
(:test)
function essaiBandeauDAlerte(logger as Logger) as Boolean {
    var reglages = System.getDeviceSettings();
    var image = Graphics.createBufferedBitmap({ :width => reglages.screenWidth, :height => reglages.screenHeight }).get() as Graphics.BufferedBitmap;
    var dc = image.getDc();
    var palette = new Palette();
    var ecrans = [new GeneralEssai(), new VmgEssai(), new PumpingEssai(), new TimerEssai()] as Array<Ecran>;
    for (var i = 0; i < ecrans.size(); i++) {
        var ecran = ecrans[i];
        var e = EnregistreurMuet.enCours();
        e.enregistre = false;
        BandeauxVus.nombre = 0;
        e.passer(5);
        ecran.dessiner(dc, e, palette);
        Test.assert(BandeauxVus.nombre == 0);
        e.tomber();
        ecran.dessiner(dc, e, palette);
        Test.assert(BandeauxVus.nombre == 1 && BandeauxVus.aide);
        e.gps.recevoir(Time.now().value() - 3600, true);
        Test.assert(e.gpsPerdu());
        ecran.dessiner(dc, e, palette);
        Test.assert(BandeauxVus.nombre == 2);
        e.mettreEnPause();
        ecran.dessiner(dc, e, palette);
        Test.assert(BandeauxVus.nombre == 2);
        var t = EnregistreurMuet.enCours();
        EnregistreurEssai.armer(t);
        t.tomber();
        ecran.dessiner(dc, t, palette);
        var surTimer = i == ecrans.size() - 1;
        Test.assert(BandeauxVus.nombre == (surTimer ? 2 : 3) && BandeauxVus.aide == surTimer);
        t.timer.taire();
    }
    return true;
}

// Toutes les activités, sur chacun de leurs écrans, l'alerte levée : la question de la pause se ferme, un seul appui essaie de
// relancer sans jamais mettre en pause, l'alerte reste tant que la montre refuse, et s'efface quand elle repart.
(:test)
function essaiRelanceDeTousLesSports(logger as Logger) as Boolean {
    var reglages = System.getDeviceSettings();
    var image = Graphics.createBufferedBitmap({ :width => reglages.screenWidth, :height => reglages.screenHeight }).get() as Graphics.BufferedBitmap;
    var dc = image.getDc();
    var haut = WatchUi.KEY_ENTER;
    var codes = ([] as Array<Number>).addAll(FAMILLES);
    codes.addAll([1, 2, 3, 4, 5, 6, 7, 8, CODE_BATEAU, CODE_FRACTIONNE_VELO] as Array<Number>);
    var vus = 0;
    for (var tour = 0; tour < 2; tour++) {
        var e = EnregistreurMuet.enCours();
        if (tour == 1) {
            // « Timer » s'ajoute, son timer arrêté et tenu pour dit.
            EnregistreurEssai.armer(e);
            e.timer.commander(CMD_ARRETER);
            e.timer.taire();
            e.timer.aDire = false;
        }
        var vue = new VueEssai(e);
        for (var i = 0; i < codes.size(); i++) {
            e.activite = codes[i];
            var nombre = vue.nombre();
            for (var k = 0; k < nombre; k++) {
                var ecran = vue.ecran();
                e.enregistre = true;
                e.passer(1);
                vue.touche(haut);
                var bien = vue.choixMontre() && !e.enregistrementPerdu();
                e.tomber();
                bien = bien && e.enregistrementPerdu() && !vue.choixMontre() && !vue.pose(dc) && vue.ecran() == ecran;
                bien = bien && vue.touche(haut) && e.essais == 1 && e.etat == EN_COURS && e.enregistrementPerdu() && !vue.choixMontre() && e.vibrations == 0;
                e.accepte = true;
                bien = bien && vue.touche(haut) && e.essais == 2 && e.etat == EN_COURS && !e.enregistrementPerdu() && !vue.choixMontre() && e.vibrations == 1;
                bien = bien && !vue.pose(dc) && vue.ecran() == ecran;
                if (!bien) {
                    logger.error("activité " + codes[i] + ", écran " + k + ", tour " + tour);
                    Test.assert(false);
                }
                vus += 1;
                vue.ecranSuivant();
            }
        }
    }
    logger.debug(codes.size() + " activités, " + vus + " écrans");
    return true;
}

// L'alerte pendant un timer : le haut droit ouvre toujours l'écran de choix, dont le milieu gauche enregistre ici ; pendant
// le retard d'un départ, il propose encore de tout mettre en pause.
(:test)
function essaiAlertePendantUnTimer(logger as Logger) as Boolean {
    var e = EnregistreurMuet.enCours();
    EnregistreurEssai.armer(e);
    var vue = new VueEssai(e);
    e.enregistre = false;
    e.passer(3);
    Test.assert(choixMilieuGauche(e.ditEnregistrer(), e.timer.telephone) == :tout);
    e.tomber();
    Test.assert(choixMilieuGauche(e.ditEnregistrer(), e.timer.telephone) == :ici);
    Test.assert(vue.touche(WatchUi.KEY_ENTER) && vue.choixMontre() && e.essais == 0);
    e.accepte = true;
    Test.assert(vue.touche(WatchUi.KEY_UP) && !vue.choixMontre() && e.essais == 1 && e.enregistreVraiment() && e.etat == EN_COURS);
    Test.assert((e.timer.course as CourseTimer).etat == TIMER_COURT && !e.enregistrementPerdu());
    e.timer.taire();
    return true;
}

// --- Les listes du téléphone et les timers au poignet (éléments 363 et 364). ---

// Les listes gardées par le simulateur, mises de côté le temps d'un essai, avec celles déjà lues.
(:test)
class ListesGardees {
    static const CLES = [CLE_ACTIVITES, CLE_SEANCES, CLE_TIMERS, CLE_VERSION_LISTES, CLE_DERNIERE_ACTIVITE, CLE_DERNIER_ID, CLE_DERNIERE_FIN, CLE_DERNIER_VENT, CLE_DERNIERES_VAGUES, CLE_TIMER_CLOS] as Array<String>;
    hidden var _valeurs as Array<Application.PropertyValueType> = [] as Array<Application.PropertyValueType>;
    hidden var _recues as Dictionary<Number, Array<Number>>;
    hidden var _fiches as Array<FicheRecue>;

    function initialize() {
        _recues = activitesRecues;
        _fiches = fichesRecues;
        for (var i = 0; i < CLES.size(); i++) {
            _valeurs.add(Application.Storage.getValue(CLES[i]) as Application.PropertyValueType);
            Application.Storage.deleteValue(CLES[i]);
        }
        retenirActivites([]);
    }

    function rendre() as Void {
        activitesRecues = _recues;
        fichesRecues = _fiches;
        for (var i = 0; i < CLES.size(); i++) {
            var valeur = _valeurs[i];
            if (valeur == null) {
                Application.Storage.deleteValue(CLES[i]);
            } else {
                Application.Storage.setValue(CLES[i], valeur);
            }
        }
    }

    static function cfg(version as Number, seances as Array, timers as Array) as Dictionary {
        return { "t" => "cfg", "v" => version, "a" => [["run-intervals", "Fractionné", 80, 0xC25700]], "p" => seances, "u" => timers };
    }
}

// Listes perdues après l'heure : redemandées lentement jusqu'à la confirmation, puis plus rien. Un changement s'accuse à sa
// version ; une séance effacée s'en va ; la version est retrouvée à l'ouverture suivante.
(:test)
function essaiListesRedemandees(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var e = new EnregistreurEssai();
    var l = new LiaisonEssai(e);
    var dix = ["10-10", [[1, 20, 10, 10]]];
    var trente = ["30-30", [[1, 20, 30, 30]]];
    var salle = ["Muscu salle", [[1, 4, 40, 120]]];
    var bien = l.bonjour(1000, 1, 0);
    // L'heure arrive trois fois, les listes jamais.
    for (var i = 0; i < 3; i++) {
        l.rendreLHeure();
        bien = bien && l.apres(4) == null && l.bonjour(1, 1, 0);
    }
    for (var i = 0; i < 20; i++) {
        bien = bien && l.apres(29) == null && l.bonjour(1, 1, 0);
    }
    // Elles arrivent : accusées aussitôt, et confirmées par le téléphone.
    l.recevoir(ListesGardees.cfg(77, [dix, trente], [salle]));
    bien = bien && e.timer.seances.size() == 2 && e.timer.timers.size() == 1 && e.timer.timers[0].muscu && !e.timer.seances[0].muscu;
    bien = bien && l.bonjour(0, 1, 77) && l.bonjour(30, 1, 77);
    l.recevoir({ "t" => "cfg", "v" => 77 });
    bien = bien && l.apres(60) == null && l.apres(600) == null && e.timer.seances.size() == 2;
    // Un changement en cours de route, une séance et le timer effacés ; redites, elles sont seulement accusées.
    l.recevoir(ListesGardees.cfg(78, [trente], []));
    bien = bien && e.timer.seances.size() == 1 && e.timer.seances[0].nom.equals("30-30") && e.timer.timers.size() == 0;
    bien = bien && l.bonjour(0, 1, 78);
    l.recevoir(ListesGardees.cfg(78, [trente], []));
    bien = bien && l.bonjour(0, 0, 78) && l.apres(600) == null;
    // L'ouverture suivante : la version et les listes gardées.
    var suivante = new EnregistreurEssai();
    suivante.timer.relireSeances();
    var l2 = new LiaisonEssai(suivante);
    // Un message resté en attente, rendu avant le premier bonjour, ne confirme rien.
    l2.recevoir({ "t" => "cfg", "v" => 78 });
    bien = bien && suivante.timer.seances.size() == 1 && l2.bonjour(1000, 1, 78);
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Un téléphone d'avant : ses listes sans version valent confirmation, les timers d'ici restent, et le téléphone à jour
// saura à la version nulle qu'il doit tout redire.
(:test)
function essaiListesDUnAncienTelephone(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var e = new EnregistreurEssai();
    var l = new LiaisonEssai(e);
    var bien = l.bonjour(1000, 1, 0);
    l.recevoir(ListesGardees.cfg(77, [], [["Muscu", [[1, 4, 40, 120]]]]));
    bien = bien && l.bonjour(0, 1, 77);
    l.recevoir({ "t" => "cfg", "a" => [], "p" => [["A", [[1, 3, 30, 20]]]] });
    bien = bien && e.timer.seances.size() == 1 && e.timer.timers.size() == 1;
    for (var i = 0; i < 3; i++) {
        l.rendreLHeure();
    }
    bien = bien && l.apres(600) == null;
    var l2 = new LiaisonEssai(e);
    bien = bien && l2.bonjour(1000, 1, 0);
    garde.rendre();
    Test.assert(bien);
    return true;
}

// La vraie liste de l'utilisateur au 26/12, telle que le téléphone l'envoie (noms coupés à 28 lettres) ; et trente séances.
(:test)
function essaiVraieListe(logger as Logger) as Boolean {
    var s = new SuiviTimer();
    s.retenirSeances([
        ["20X 10-10", [[1, 20, 10, 10]]], ["20 X 20-20", [[1, 20, 20, 20]]], ["Teste fcmax", [[0, 0, 600], [1, 3, 120, 60], [0, 2, 300]]],
        ["20 × 0:30 / 0:25", [[1, 20, 30, 25]]], ["Échauffement 10:00 + 10 × 2:", [[0, 0, 600], [1, 10, 120, 45], [0, 2, 600]]]
    ]);
    Test.assert(s.seances.size() == 5 && s.seances[4].blocs.size() == 3 && s.timers.size() == 0);
    Test.assertEqual(formaterReste(dureeSeance(s.seances[4].blocs) - TIMER_DEPART_MS), "46:45");
    var trente = [] as Array<Object>;
    for (var i = 0; i < 31; i++) {
        trente.add(["S" + i, [[1, 3, 30, 20]]]);
    }
    s.retenirSeances(trente);
    s.retenirTimers(trente);
    Test.assert(s.seances.size() == 30 && s.timers.size() == 30 && s.timers[29].nom.equals("S29"));
    return true;
}

// La ligne « Timer » d'Entraînement : elle paraît et s'en va avec les timers, avec ou sans activité reçue ; « OK » n'y mène
// à aucune session, et l'activité choisie reste une vraie activité.
(:test)
function essaiLigneTimer(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var salle = [["Muscu salle", [[1, 4, 40, 120]]]];
    var e = new EnregistreurEssai();
    var o = e.ouverture;
    // Sans activité reçue ni timer, la famille mène droit à « Prêt » ; avec un timer, elle reste à choisir, au-dessus de lui.
    e.activite = FAMILLE_ENTRAINEMENT;
    o.validerSport(e);
    var bien = o.phase == :pret && o.revenirAuSport(e) && o.phase == :famille;
    e.timer.retenirTimers(salle);
    o.validerSport(e);
    bien = bien && o.phase == :activite && !o.surTimer() && o.choix(e).size() == 2 && o.choisi(e) == FAMILLE_ENTRAINEMENT;
    o.changerSport(e, 1);
    bien = bien && o.surTimer() && o.choisi(e) == LIGNE_TIMER && e.activite == FAMILLE_ENTRAINEMENT;
    o.validerSport(e);
    bien = bien && o.phase == :activite && o.surTimer();
    // Le dernier timer effacé pendant qu'on est dessus : la ligne s'en va, rien ne bloque.
    e.timer.retenirTimers([]);
    o.suivreTimers(e);
    bien = bien && !o.surTimer() && o.choix(e).size() == 1 && o.choisi(e) == FAMILLE_ENTRAINEMENT;
    o.changerSport(e, 1);
    o.validerSport(e);
    bien = bien && o.phase == :pret && o.revenirAuSport(e) && o.phase == :famille;
    // Avec deux activités de fractionné, la seconde utilisée en dernier.
    retenirActivites([["run-intervals", "Fractionné", 80, 0xC25700], ["bike-intervals", "Fractionné vélo", 81, 0xC07243], ["a-trail", "Trail", 20, 0xF0504A]]);
    Application.Storage.setValue(CLE_DERNIER_ID, "bike-intervals");
    bien = bien && o.choix(e) == FAMILLES;
    e.timer.retenirTimers(salle);
    o.validerSport(e);
    bien = bien && o.choix(e).size() == 3 && activitesDe(FAMILLE_ENTRAINEMENT).size() == 2 && e.activite == CODE_RECUES + 1;
    o.changerSport(e, -1);
    o.changerSport(e, -1);
    bien = bien && o.surTimer() && e.activite == CODE_RECUES;
    var ligne = activiteDeCode(o.choisi(e));
    bien = bien && ligne.nomAffiche().equals(WatchUi.loadResource(Rez.Strings.TitreTimer)) && ligne.couleur == activiteDeCode(FAMILLE_ENTRAINEMENT).couleur && logoDe(ligne, true) != null;
    // Des familles, puis de nouveau la liste : jamais sur « Timer » d'emblée.
    bien = bien && o.revenirAuxFamilles(e) && e.activite == FAMILLE_ENTRAINEMENT;
    o.validerSport(e);
    bien = bien && !o.surTimer() && e.activite == CODE_RECUES + 1;
    // Les autres familles ne la montrent pas.
    e.activite = CODE_RECUES + 2;
    bien = bien && o.choix(e).size() == 1;
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Un timer choisi au poignet : dit au téléphone avec k à 1, sans enregistrement d'aucun côté, même quand un téléphone
// d'avant le prend pour un fractionné ; fini, « Prêt » porte une vraie activité et le bas droit ramène à « Sport ».
(:test)
function essaiTimerAuPoignet(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    retenirActivites([["run-intervals", "Fractionné", 80, 0xC25700], ["bike-intervals", "Fractionné vélo", 81, 0xC07243]]);
    Application.Storage.setValue(CLE_DERNIER_ID, "bike-intervals");
    var e = new EnregistreurEssai();
    var o = e.ouverture;
    var l = new LiaisonEssai(e);
    e.timer.retenirTimers([["A", [[1, 3, 30, 20]]]]);
    o.commencer(e);
    var bien = o.phase == :activite && e.activite == CODE_RECUES + 1;
    o.changerSport(e, -1);
    o.changerSport(e, -1);
    bien = bien && o.surTimer();
    // Ce que fait le choix d'un timer (choisirDansMenuTimer), sans l'écran ni la vraie liaison, où le simulateur se fige.
    e.timer.lancer(e.timer.timers[0]);
    o.quitterTimer(e);
    o.phase = :pret;
    e.relierAuTimer();
    var c = e.timer.course as CourseTimer;
    bien = bien && !o.surTimer() && e.activite == CODE_RECUES + 1 && e.etat == AVANT_DEPART && c.muscu && !c.auJournal;
    var m = l.apres(1000);
    bien = bien && m != null && "tm".equals(m["t"]) && m["k"] == 1 && m["r"] == 0;
    // Le téléphone le redit, enregistrant autre chose : rien ne démarre ici.
    l.recevoir(EnregistreurEssai.duTelephone(e, [] as Array<Number>, { "s" => [], "p" => ENR_COURS }));
    bien = bien && e.departs == 0 && e.etat == AVANT_DEPART && !e.timer.aDire && c.muscu;
    // « Enregistrer ici » pendant qu'il court : la session d'ici ne se dit pas au téléphone comme à suivre.
    e.etat = EN_COURS;
    e.timer.commencerSession();
    e.timer.commander(CMD_PAUSE);
    m = l.apres(1);
    if (m != null && "ok".equals(m["t"])) {
        m = l.apres(1);
    }
    bien = bien && m != null && "tm".equals(m["t"]) && m["r"] == 0 && m["k"] == 1 && e.timer.pourLeJournal().size() == 0;
    e.etat = AVANT_DEPART;
    // Arrêté : « Prêt » sur la vraie activité, puis « Sport ».
    e.timer.commander(CMD_ARRETER);
    bien = bien && !e.timer.actif() && (e.optionsDeSession()[:name] as String).equals("Fractionné vélo");
    bien = bien && o.revenirAuSport(e) && o.phase == :activite && !o.surTimer() && o.choix(e).size() == 3;
    e.timer.taire();
    // Un fractionné lancé ensuite n'en garde rien.
    e.timer.retenirSeances([["B", [[1, 3, 30, 20]]]]);
    e.timer.lancer(e.timer.seances[0]);
    var neuf = e.timer.course as CourseTimer;
    m = l.apres(1);
    bien = bien && neuf.auJournal && !neuf.muscu && m != null && !m.hasKey("k");
    e.timer.taire();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Tout en pause au poignet, puis tout repris : le timer et la session d'ici, et ce qui en part au téléphone. La pause du
// timer seul ne touche pas à la session.
(:test)
function essaiToutEnPause(logger as Logger) as Boolean {
    var e = EnregistreurEssai.enTimer();
    var c = e.timer.course as CourseTimer;
    Test.assert(!e.quelqueChoseEnPause());
    e.timer.commander(CMD_PAUSE);
    Test.assert(e.etat == EN_COURS && c.pauseEnr.size() == 0 && e.quelqueChoseEnPause());
    e.toutReprendre();
    Test.assert(!e.quelqueChoseEnPause() && c.pauseEnr.size() == 0);
    e.timer.taire();
    // Un autre timer : deux pauses de la même milliseconde n'en font qu'une.
    e = EnregistreurEssai.enTimer();
    c = e.timer.course as CourseTimer;
    e.toutMettreEnPause();
    Test.assert(e.etat == EN_PAUSE && c.etat == TIMER_PAUSE && c.pauseEnr[0] == CMD_PAUSE && e.timer.aDire);
    e.toutReprendre();
    Test.assert(e.etat == EN_COURS && e.timer.actif() && !e.quelqueChoseEnPause() && c.pauseEnr[0] == CMD_REPRENDRE);
    // Sans session ici, « tout » vaut pour celle du téléphone ; tenue pour repartie dès la reprise, il ne bloque rien.
    var seul = EnregistreurEssai.enTimer();
    seul.etat = AVANT_DEPART;
    seul.timer.telephone = ENR_COURS;
    seul.toutMettreEnPause();
    Test.assert(seul.etat == AVANT_DEPART && (seul.timer.course as CourseTimer).pauseEnr[0] == CMD_PAUSE);
    seul.timer.telephone = ENR_PAUSE;
    seul.toutReprendre();
    Test.assert(!seul.quelqueChoseEnPause() && (seul.timer.course as CourseTimer).pauseEnr[0] == CMD_REPRENDRE);
    // Repris avant que le téléphone ait répondu à « tout » : il se dit encore en cours, sa reprise est notée quand même.
    // La montre n'accorde que trois minuteurs : ceux d'avant s'arrêtent.
    e.timer.taire();
    seul.timer.taire();
    var vite = EnregistreurEssai.enTimer();
    vite.etat = AVANT_DEPART;
    vite.timer.telephone = ENR_COURS;
    vite.toutMettreEnPause();
    vite.toutReprendre();
    Test.assert((vite.timer.course as CourseTimer).pauseEnr[0] == CMD_REPRENDRE && vite.timer.aDire);
    // Un timer neuf ne garde rien de ce que disait le téléphone pendant celui d'avant.
    vite.timer.lancer(vite.timer.seances[0]);
    Test.assert(vite.timer.telephone == ENR_AUCUN);
    vite.timer.taire();
    return true;
}

// La pause faite au téléphone arrête la session d'ici, sans toucher au timer ; redite, elle ne la remet pas en pause après
// une reprise au poignet ; arrivée trop tard, le téléphone ayant fini, elle n'arrête rien.
(:test)
function essaiPauseDuTelephone(logger as Logger) as Boolean {
    var e = EnregistreurEssai.enTimer();
    var liaison = new LiaisonEssai(e);
    var c = e.timer.course as CourseTimer;
    var rien = [] as Array<Number>;
    var pause = { "s" => [CMD_PAUSE, 40], "p" => ENR_PAUSE };
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, { "s" => rien, "p" => ENR_COURS }));
    Test.assert(e.etat == EN_COURS && !e.timer.aDire && e.departs == 0);
    // L'écran de choix ouvert au même moment : la pause du téléphone vaut tout de suite, et il se referme.
    var vue = new TrackerVue(e);
    vue.ouvrirChoix();
    Test.assert(vue.choixMontre());
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, pause));
    Test.assert(e.etat == EN_PAUSE && c.etat == TIMER_COURT && !e.timer.aDire && !vue.choixMontre());
    // Rien à redire de ce qui vient de lui : au plus un accusé.
    if (liaison.parti != null) {
        Test.assert("ok".equals((liaison.parti as Dictionary)["t"]));
    }
    e.toutReprendre();
    Test.assert(e.etat == EN_COURS && c.pauseEnr[0] == CMD_REPRENDRE && e.timer.aDire);
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, pause));
    Test.assert(e.etat == EN_COURS && e.timer.aDire);
    // Un accusé d'avant la reprise ne la fait pas oublier ; celui qui la connaît, oui.
    liaison.recevoir({ "t" => "ok", "i" => EnregistreurEssai.duTelephone(e, rien, {})["i"], "n" => 0, "s" => [CMD_PAUSE, 40] });
    Test.assert(e.timer.aDire);
    liaison.recevoir({ "t" => "ok", "i" => EnregistreurEssai.duTelephone(e, rien, {})["i"], "n" => 0, "s" => c.pauseEnr });
    Test.assert(!e.timer.aDire);
    // Pause puis fin au téléphone, apprises ensemble : la session d'ici continue.
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, { "s" => [CMD_PAUSE, 100000], "p" => ENR_AUCUN, "r" => 0 }));
    Test.assert(e.etat == EN_COURS);
    // La session d'ici partie après le timer ne se partage pas.
    var autre = EnregistreurEssai.enTimer();
    var liaisonAutre = new LiaisonEssai(autre);
    // Arrêté d'abord : la fin de la session l'enverrait sinon par la vraie liaison, où le simulateur se fige.
    autre.timer.commander(CMD_ARRETER);
    autre.supprimer();
    autre.fermeture = false;
    autre.etat = EN_COURS;
    Application.Storage.deleteValue(CLE_TIMER_CLOS);
    liaisonAutre.recevoir(EnregistreurEssai.duTelephone(autre, rien, pause));
    Test.assert(autre.etat == EN_COURS);
    e.timer.taire();
    autre.timer.taire();
    return true;
}

// Un téléphone d'avant ce partage : la pause du timer marche comme avant, celle de l'enregistrement reste ici, sans être
// redite sans fin.
(:test)
function essaiAncienTelephone(logger as Logger) as Boolean {
    var e = EnregistreurEssai.enTimer();
    var liaison = new LiaisonEssai(e);
    var c = e.timer.course as CourseTimer;
    e.toutMettreEnPause();
    Test.assert(e.timer.aDire);
    liaison.recevoir({ "t" => "ok", "i" => EnregistreurEssai.duTelephone(e, c.commandes, {})["i"], "n" => 1 });
    Test.assert(!e.timer.aDire && e.etat == EN_PAUSE);
    liaison.recevoir(EnregistreurEssai.duTelephone(e, c.commandes, {}));
    Test.assert(!e.timer.aDire && e.etat == EN_PAUSE && e.timer.telephone == ENR_COURS);
    e.timer.taire();
    return true;
}

// Téléphone en pause quand son timer arrive : la session d'ici attend sa reprise, et ne part qu'une fois.
(:test)
function essaiDepartRetenu(logger as Logger) as Boolean {
    var e = EnregistreurEssai.enTimer();
    e.etat = AVANT_DEPART;
    var liaison = new LiaisonEssai(e);
    var rien = [] as Array<Number>;
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, { "s" => rien, "p" => ENR_PAUSE }));
    Test.assert(e.departs == 0 && signeEnregistrement(e.etat, false, e.timer.telephone) == :telPause && e.quelqueChoseEnPause());
    var reprise = { "s" => [CMD_REPRENDRE, 50], "p" => ENR_COURS };
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, reprise));
    Test.assert(e.departs == 1 && e.etat == EN_COURS && !e.quelqueChoseEnPause());
    // La session d'ici finie : le même message redit n'en fait pas partir une autre.
    e.etat = AVANT_DEPART;
    liaison.recevoir(EnregistreurEssai.duTelephone(e, rien, reprise));
    Test.assert(e.departs == 1);
    e.timer.taire();
    return true;
}

// Un accusé parti avant la dernière commande ne la fait pas oublier ; celui qui la compte, oui.
(:test)
function essaiAccuseEnRetard(logger as Logger) as Boolean {
    var e = new Enregistreur();
    var s = e.timer;
    s.horloge.lireMontre(Time.now().value(), System.getTimer());
    s.retenirSeances([["A", [[1, 3, 30, 20]]]]);
    s.lancer(s.seances[0]);
    var depart = (s.course as CourseTimer).departMs;
    var instant = [(depart / 1000).toNumber(), (depart % 1000).toNumber()];
    var liaison = new LiaisonEssai(e);
    Test.assert(s.commander(CMD_PAUSE));
    liaison.recevoir({ "t" => "ok", "i" => instant, "n" => 0 });
    Test.assert(s.aDire);
    liaison.recevoir({ "t" => "ok", "i" => instant, "n" => 1 });
    Test.assert(!s.aDire);
    s.taire();
    return true;
}

// Un timer clos avec sa session n'est ni repris ni relancé quand le téléphone le redit ; un autre l'est.
(:test)
function essaiTimerClos(logger as Logger) as Boolean {
    var e = new Enregistreur();
    var s = e.timer;
    s.horloge.lireMontre(Time.now().value(), System.getTimer());
    s.retenirSeances([["A", [[1, 3, 30, 20]]]]);
    s.lancer(s.seances[0]);
    var depart = (s.course as CourseTimer).departMs;
    s.retenirLaFin();
    s.taire();
    var rouverte = new Enregistreur();
    var liaison = new LiaisonEssai(rouverte);
    liaison.recevoir({ "t" => "tm", "i" => [(depart / 1000).toNumber(), (depart % 1000).toNumber()], "n" => "A", "w" => [[1, 3, 30, 20]], "c" => [], "r" => 1, "e" => 0 });
    Test.assert(rouverte.etat == AVANT_DEPART && rouverte.timer.course == null);
    Test.assert(rouverte.timer.finRetenue(depart) != null && rouverte.timer.finRetenue(depart + 1000) == null);
    // Sa fin est redite au téléphone (rien ne part si le simulateur se dit sans téléphone).
    var parti = liaison.parti;
    if (System.getDeviceSettings().phoneConnected) {
        Test.assert(parti != null);
    }
    if (parti != null) {
        var commandes = parti["c"] as Array;
        Test.assert("tm".equals(parti["t"]) && commandes.size() == 2 && commandes[0] == CMD_ARRETER && commandes[1] == rouverte.timer.finRetenue(depart));
    }
    Application.Storage.deleteValue(CLE_TIMER_CLOS);
    return true;
}

// --- Une sortie enregistrée des deux côtés, sans timer (élément 377). ---

// Le calcul seul : l'âge d'un message, la fin voulue, les départs voisins, les répétitions, le bandeau.
(:test)
function essaiDepart(logger as Logger) as Boolean {
    Test.assert(messageFrais(1000000l, 1060000l) && !messageFrais(1000000l, 1060001l) && !messageFrais(1061000l, 1000000l));
    var d = new Depart();
    Test.assert(d.peutPartir(5000000l, 5000000l) && !d.lier(1l, ENR_COURS, 1l) && !d.envoiDu(0));
    d.finMs = 5000000l;
    Test.assert(!d.peutPartir(4999999l, 5100000l) && !d.peutPartir(5000000l, 5100000l) && d.peutPartir(5000001l, 5100000l));
    // Une fin datée de plus tard que maintenant : la montre n'était pas à l'heure.
    Test.assert(d.peutPartir(4000000l, 4900000l) && !d.peutPartir(4000000l, 4950000l));
    // Une session d'ici partie à 10 000 s. Autre départ, instant, phase, lié ou non.
    var cas = [
        [10000000l, 20000000l, ENR_AUCUN, true], [10119999l, 20000000l, ENR_COURS, true], [10120000l, 20000000l, ENR_COURS, false],
        [9880001l, 20000000l, ENR_PAUSE, true], [9880000l, 20000000l, ENR_COURS, false], [10060000l, 20000000l, ENR_AUCUN, false],
        [15000000l, 15119999l, ENR_COURS, true], [15000000l, 15120000l, ENR_COURS, false], [2000000l, 10119999l, ENR_COURS, true], [2000000l, 10120000l, ENR_COURS, false]
    ] as Array<[Long, Long, Number, Boolean]>;
    for (var i = 0; i < cas.size(); i++) {
        var c = cas[i];
        d = new Depart();
        d.ouvrir(10000000l);
        d.pause = [CMD_PAUSE, 5000] as Array<Number>;
        var lie = d.lier(c[0], c[2], c[1]);
        // Le plus ancien départ l'emporte, et la pause garde son heure.
        var attendu = lie && c[0] < 10000000l ? c[0] : 10000000l;
        if (lie != c[3] || d.departMs != attendu || attendu + d.pause[1] != 10005000l) {
            logger.error("cas " + i);
            Test.assert(false);
        }
    }
    // La plus récente des deux pauses, d'où qu'elle soit comptée.
    d = new Depart();
    d.ouvrir(10000000l);
    d.noterPause(CMD_PAUSE, 10005000l);
    Test.assert(!d.recevoirPause([CMD_REPRENDRE, 1000] as Array<Number>, 10003000l) && d.recevoirPause([CMD_REPRENDRE, 2001] as Array<Number>, 10003000l));
    Planche.verifierSuite(logger, d.pause, [CMD_REPRENDRE, 5001] as Array<Number>);
    d.noterPause(CMD_PAUSE, 10004000l);
    Planche.verifierSuite(logger, d.pause, [CMD_PAUSE, 5002] as Array<Number>);
    // Sans un mot du téléphone : dix fois vite, puis lentement, dix minutes en tout ; ensuite, sans fin.
    for (var tour = 0; tour < 2; tour++) {
        d.ouvrir(10000000l);
        if (tour == 1) {
            d.entendre(1l, [] as Array<Number>);
        }
        var envois = [] as Array<Number>;
        for (var s = 100; s < 1000; s++) {
            if (d.envoiDu(s)) {
                d.dit(s);
                envois.add(s);
            }
        }
        Test.assert(envois.size() == (tour == 0 ? 28 : 38) && envois[1] == 104 && envois[9] == 136 && envois[10] == 166 && (tour == 1 || envois[27] == 676));
    }
    // L'heure reculée ne bloque pas.
    Test.assert(d.envoiDu(3));
    // Le téléphone à ouvrir : dit une fois, huit secondes ; puis parti, puis fini.
    d.ouvrir(10000000l);
    Test.assert(d.noterTelephone(ENR_AUCUN, true, 1000) && d.bandeau(8999) == :ouvrir && d.bandeau(9000) == null);
    Test.assert(!d.noterTelephone(ENR_AUCUN, true, 9000) && d.bandeau(9000) == null && !d.attendreTelephone(90000));
    Test.assert(!d.noterTelephone(ENR_COURS, false, 91000) && d.noterTelephone(ENR_AUCUN, false, 92000) && d.bandeau(92000) == :absent);
    Test.assert(!d.noterTelephone(ENR_AUCUN, false, 93000) && !d.attendreTelephone(200000) && d.bandeau(200000) == null);
    // Il n'est pas encore parti : le temps de se préparer, puis dit une fois.
    d.ouvrir(10000000l);
    Test.assert(!d.noterTelephone(ENR_AUCUN, false, 1000) && !d.attendreTelephone(12999) && d.bandeau(12999) == null);
    Test.assert(d.attendreTelephone(13000) && d.bandeau(13000) == :absent && !d.attendreTelephone(14000));
    d.ouvrir(10000000l);
    Test.assert(!d.noterTelephone(ENR_AUCUN, false, 1000) && !d.noterTelephone(ENR_COURS, false, 8000) && !d.attendreTelephone(60000));
    // Le compteur de la montre fait son tour.
    d.ouvrir(10000000l);
    Test.assert(!d.noterTelephone(ENR_AUCUN, false, 5000) && !d.attendreTelephone(-9000) && !d.attendreTelephone(2000) && d.attendreTelephone(3000));
    Test.assert(d.bandeau(-1) == null);
    return true;
}

// L'enregistreur d'une sortie : les vrais départs, pauses et fins, la montre obéissant, à une heure donnée à la main.
(:test)
class EnregistreurSortie extends EnregistreurMuet {
    var msEssai as Long;

    function initialize(ms as Long) {
        EnregistreurMuet.initialize();
        msEssai = ms;
        accepte = true;
    }

    function maintenantMs() as Long {
        return msEssai;
    }

    function demarrerAvecLeTelephone(fiche as FicheRecue or Null) as Void {
        departs += 1;
        Enregistreur.demarrerAvecLeTelephone(fiche);
    }
}

// Une montre et ce qu'elle envoie à un téléphone écrit en dur, seconde par seconde. Les messages d'exemple sont le contrat
// avec le téléphone (src/recording/watchDeparture.ts) : les mêmes y sont lus et écrits.
(:test)
class SortieEssai {
    // Départ d'une sortie : le 14 novembre 2023, 22:13:20,250.
    static const DEPART_MS = 1700000000250l;
    static const SURF = ["surf", "Surf", 60, 0x627386] as Array<String or Number>;
    static const COURSE = ["running", "Course", 20, 0xD93636] as Array<String or Number>;

    var e as EnregistreurSortie;
    var l as LiaisonEssai;

    // Ouverte ces secondes après le départ de la sortie.
    function initialize(apresS as Number) {
        e = new EnregistreurSortie(DEPART_MS + 1000l * apresS);
        l = new LiaisonEssai(e);
        l.heureS = 1700000000 + apresS;
    }

    // Un message du téléphone, envoyé à l'instant : départ de la sortie plus decalageMs, état, dernière pause, le reste.
    function enTel(decalageMs as Number, p as Number, s as Array<Number>, plus as Dictionary) as Dictionary {
        var m = { "t" => "en", "i" => ecrireInstant(DEPART_MS + decalageMs), "d" => ecrireInstant(e.msEssai), "p" => p, "s" => s, "a" => SURF, "e" => 0 } as Dictionary;
        var cles = plus.keys();
        for (var i = 0; i < cles.size(); i++) {
            m.put(cles[i], plus[cles[i]]);
        }
        return m;
    }

    // Ce que la montre répond aussitôt ; null si rien ne part.
    function reponse(m as Dictionary) as Dictionary or Null {
        l.onComplete();
        l.parti = null;
        l.recevoir(m);
        return l.parti;
    }

    // Les messages de la sortie (« en », « ek ») partis pendant ces secondes, chacun rendu par la montre.
    function passer(secondes as Number) as Array<Dictionary> {
        var partis = [] as Array<Dictionary>;
        for (var i = 0; i < secondes; i++) {
            e.msEssai += 1000l;
            var m = l.apres(1);
            if (m != null && ("en".equals(m["t"]) || "ek".equals(m["t"]))) {
                partis.add(m);
            }
        }
        return partis;
    }

    // Un appui qui démarre, met en pause ou reprend, et le message qui en part.
    function appuyer() as Dictionary or Null {
        e.demarrerOuPause();
        l.onComplete();
        l.parti = null;
        l.direLeDepart();
        return l.parti;
    }

    // Le téléphone connaît l'état d'ici.
    function accuser() as Void {
        l.recevoir({ "t" => "ek", "i" => ecrireInstant(e.depart.departMs as Long), "p" => e.intention(), "s" => e.depart.pause });
    }

    function finir() as Void {
        if (e.etat != AVANT_DEPART) {
            e.supprimer();
        }
        e.timer.taire();
    }

    static function est(m as Dictionary or Null, type as String, p as Number, s as Array<Number>) as Boolean {
        return m != null && type.equals(m["t"]) && m["p"] == p && pareil(m["s"] as Object, s);
    }

    // Deux messages, ou deux morceaux de messages, de même contenu.
    static function pareil(a as Object or Null, b as Object or Null) as Boolean {
        if (a instanceof Lang.Dictionary && b instanceof Lang.Dictionary) {
            var cles = a.keys();
            var bien = a.size() == b.size();
            for (var i = 0; i < cles.size(); i++) {
                bien = bien && pareil(a[cles[i]] as Object or Null, b[cles[i]] as Object or Null);
            }
            return bien;
        }
        if (a instanceof Lang.Array && b instanceof Lang.Array) {
            var memes = a.size() == b.size();
            for (var i = 0; memes && i < a.size(); i++) {
                memes = pareil(a[i] as Object or Null, b[i] as Object or Null);
            }
            return memes;
        }
        return a != null && a.equals(b);
    }
}

// Lancée au téléphone, messages écrits en dur : la session part, une fois, et le dit ; accusée, plus rien ne part.
(:test)
function essaiSortieDuTelephone(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var x = new SortieEssai(4);
    var e = x.e;
    var rien = [] as Array<Number>;
    var depart = { "t" => "en", "i" => [1700000000, 250], "d" => [1700000003, 500], "p" => 1, "s" => [], "a" => ["surf", "Surf", 60, 0x627386], "e" => 0 } as Dictionary;
    // Abîmés, ou sans activité : ni départ, ni erreur.
    var abimes = ["i", "d", "p", "s"] as Array<String>;
    var bien = true;
    for (var i = 0; i < abimes.size(); i++) {
        var m = x.enTel(0, ENR_COURS, rien, {});
        m.remove(abimes[i]);
        bien = bien && x.reponse(m) == null;
        m.put(abimes[i], "x");
        bien = bien && x.reponse(m) == null;
    }
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_COURS, rien, { "a" => "" })), "ek", ENR_COURS, rien) && e.departs == 0;
    // En pause, il attend sa reprise.
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_PAUSE, [CMD_PAUSE, 500] as Array<Number>, {})), "ek", ENR_PAUSE, [CMD_PAUSE, 500] as Array<Number>) && e.departs == 0;
    var r = x.reponse(depart);
    bien = bien && SortieEssai.pareil(r, { "t" => "en", "i" => [1700000000, 250], "d" => [1700000004, 250], "p" => 1, "s" => [], "a" => "surf", "c" => 60 });
    bien = bien && e.departs == 1 && e.etat == EN_COURS && e.essais == 1 && e.vibrations == 1 && e.ouverture.phase == :pret && "surf".equals(e.activiteCourante().id);
    // Doublé, ou redit : un accusé, jamais un second départ.
    bien = bien && SortieEssai.pareil(x.reponse(depart), { "t" => "ek", "i" => [1700000000, 250], "p" => 1, "s" => [] });
    bien = bien && e.departs == 1 && !e.depart.aDire && x.passer(700).size() == 0;
    // Un accusé ne se répond pas ; l'accusé d'une autre sortie ne compte pas.
    e.depart.redire();
    bien = bien && x.reponse({ "t" => "ek", "i" => [1700000001, 250], "p" => 1, "s" => [] }) == null && e.depart.aDire;
    bien = bien && x.reponse({ "t" => "ek", "i" => [1700000000, 250], "p" => 1, "s" => [] }) == null && !e.depart.aDire;
    x.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Lancée sur la montre : dite aussitôt, redite tant que le téléphone se tait ; Tracker à ouvrir, elle se redit encore, pour
// qu'il parte sur un message récent, sans que les réponses s'enchaînent.
(:test)
function essaiSortieDeLaMontre(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var x = new SortieEssai(0);
    var e = x.e;
    var rien = [] as Array<Number>;
    e.activite = FAMILLE_A_PIED;
    var bien = SortieEssai.pareil(x.appuyer(), { "t" => "en", "i" => [1700000000, 250], "d" => [1700000000, 250], "p" => 1, "s" => [], "a" => "", "c" => 20 });
    bien = bien && x.passer(3).size() == 0 && x.passer(1).size() == 1 && x.passer(16).size() == 4;
    // Le téléphone attend d'être ouvert.
    var attend = x.enTel(0, ENR_AUCUN, rien, { "e" => 1 });
    attend.remove("a");
    e.vibrations = 0;
    bien = bien && SortieEssai.est(x.reponse(attend), "ek", ENR_AUCUN, rien) && e.bandeauTelephone() == :ouvrir && e.vibrations == 1;
    var redits = 0;
    for (var i = 0; i < 30; i++) {
        var partis = x.passer(30);
        redits += partis.size();
        bien = bien && partis.size() >= 1 && SortieEssai.est(partis[0], "en", ENR_COURS, rien);
        attend.put("d", ecrireInstant(e.msEssai));
        bien = bien && SortieEssai.est(x.reponse(attend), "ek", ENR_AUCUN, rien);
        // Un simple accusé ne l'arrête pas non plus.
        x.accuser();
    }
    bien = bien && redits >= 30 && redits < 40 && e.vibrations == 1;
    // Il part : plus rien à dire.
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_COURS, rien, {})), "ek", ENR_COURS, rien) && x.passer(600).size() == 0;
    // Finie ici : la dernière photo le dit, et rien d'autre ne part après l'accusé.
    e.supprimer();
    var fin = x.l.apres(1);
    bien = bien && SortieEssai.est(fin, "en", ENR_AUCUN, rien) && fin != null && fin["c"] == 20;
    x.finir();
    // Un téléphone d'avant ne répond jamais : dix minutes, puis le silence, pauses comprises.
    var y = new SortieEssai(0);
    y.e.activite = FAMILLE_A_PIED;
    y.appuyer();
    bien = bien && y.passer(601).size() > 20 && y.passer(600).size() == 0;
    y.e.demarrerOuPause();
    bien = bien && y.passer(60).size() == 0 && y.e.etat == EN_PAUSE;
    y.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Un message resté en attente chez Garmin ne démarre ni ne met rien en pause, et ne s'accuse pas : le téléphone redira.
(:test)
function essaiVieuxMessage(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var x = new SortieEssai(10);
    var e = x.e;
    var rien = [] as Array<Number>;
    var vieux = x.enTel(0, ENR_COURS, rien, {});
    e.msEssai += 61000l;
    var bien = x.reponse(vieux) == null && e.departs == 0 && e.etat == AVANT_DEPART && x.passer(5).size() == 0;
    // Le même, redit à l'instant : elle part, si ancien que soit le départ du téléphone.
    e.msEssai += 3600000l;
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_COURS, rien, {})), "en", ENR_COURS, rien) && e.departs == 1;
    x.accuser();
    var pause = x.enTel(0, ENR_PAUSE, [CMD_PAUSE, 3700000] as Array<Number>, {});
    e.msEssai += 61000l;
    bien = bien && x.reponse(pause) == null && e.etat == EN_COURS && e.depart.pause.size() == 0;
    // Tout juste soixante secondes : encore bon.
    pause.put("d", ecrireInstant(e.msEssai - 60000l));
    bien = bien && x.reponse(pause) != null && e.etat == EN_PAUSE;
    x.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Finie exprès ici, le téléphone continuant : ni redite ni réouverture ne la relancent, mais un départ plus récent, oui. Fermée
// par la montre, elle repart.
(:test)
function essaiSortieFinie(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var rien = [] as Array<Number>;
    var bien = true;
    for (var tour = 0; tour < 2; tour++) {
        var x = new SortieEssai(3);
        bien = bien && x.reponse(x.enTel(0, ENR_COURS, rien, {})) != null && x.e.etat == EN_COURS;
        x.passer(100);
        if (tour == 0) {
            x.e.sauverAvantFermeture();
        } else {
            x.e.enregistrer();
        }
        x.e.timer.taire();
        var y = new SortieEssai(200);
        var r = y.reponse(y.enTel(0, ENR_COURS, rien, {}));
        bien = bien && y.e.departs == 1 - tour && SortieEssai.est(r, tour == 0 ? "en" : "ek", ENR_COURS, rien);
        if (tour == 1) {
            // Une pause puis une reprise au téléphone n'y changent rien ; un nouveau départ, si.
            bien = bien && y.reponse(y.enTel(0, ENR_COURS, [CMD_REPRENDRE, 190000] as Array<Number>, {})) != null && y.e.departs == 0;
            y.reponse(y.enTel(150000, ENR_COURS, rien, { "a" => SortieEssai.COURSE }));
            bien = bien && y.e.departs == 1 && "running".equals(y.e.activiteCourante().id);
        }
        y.finir();
        Application.Storage.deleteValue(CLE_DERNIERE_FIN);
    }
    garde.rendre();
    Test.assert(bien);
    return true;
}

// L'autre enregistre déjà : rien ne redémarre ni ne s'arrête. Deux départs voisins, ou une session toute neuve, sont la même
// sortie, sous le plus ancien départ ; sinon chacune vit seule.
(:test)
function essaiDeuxDeparts(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var rien = [] as Array<Number>;
    // Le téléphone parti une seconde avant : son départ l'emporte, il n'a rien à apprendre.
    var x = new SortieEssai(1);
    x.e.activite = FAMILLE_A_PIED;
    x.appuyer();
    var bien = SortieEssai.est(x.reponse(x.enTel(0, ENR_COURS, rien, {})), "ek", ENR_COURS, rien);
    bien = bien && x.e.depart.departMs == SortieEssai.DEPART_MS && x.e.departs == 0 && x.e.essais == 1 && x.e.activite == FAMILLE_A_PIED && x.passer(60).size() == 0;
    x.finir();
    Application.Storage.deleteValue(CLE_DERNIERE_FIN);
    // Une seconde après : c'est lui qui doit prendre celui d'ici, tant qu'il ne l'a pas fait.
    var y = new SortieEssai(0);
    y.e.activite = FAMILLE_SURF;
    y.appuyer();
    y.passer(3);
    for (var i = 0; i < 2; i++) {
        var r = y.reponse(y.enTel(1000, ENR_COURS, rien, {}));
        bien = bien && SortieEssai.est(r, "en", ENR_COURS, rien) && r != null && SortieEssai.pareil(r["i"] as Object, [1700000000, 250]);
    }
    bien = bien && SortieEssai.est(y.reponse(y.enTel(0, ENR_COURS, rien, {})), "ek", ENR_COURS, rien) && !y.e.depart.aDire;
    // Une heure plus tard, le téléphone en commence une autre : toute neuve, c'est la même sortie.
    y.passer(3600);
    bien = bien && SortieEssai.est(y.reponse(y.enTel(3600000, ENR_COURS, rien, {})), "en", ENR_COURS, rien);
    y.reponse(y.enTel(0, ENR_COURS, rien, {}));
    // Une session lancée au téléphone il y a longtemps, sans lien : accusée, ignorée, ses pauses comprises, sa fin aussi.
    var pause = [CMD_PAUSE, 3000000] as Array<Number>;
    y.e.vibrations = 0;
    bien = bien && SortieEssai.est(y.reponse(y.enTel(-900000, ENR_PAUSE, pause, {})), "ek", ENR_PAUSE, pause) && y.e.etat == EN_COURS;
    bien = bien && SortieEssai.est(y.reponse(y.enTel(-900000, ENR_AUCUN, pause, {})), "ek", ENR_AUCUN, pause) && y.e.bandeauTelephone() == null;
    bien = bien && y.e.depart.departMs == SortieEssai.DEPART_MS && y.e.vibrations == 0 && y.passer(60).size() == 0;
    y.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Les pauses, dans les deux sens : la plus récente gagne ; celle du téléphone ne vaut que s'il y est encore, et rien ne
// relance alors la session d'ici ; hors de portée, celle d'ici passe au retour. Une relance de la montre n'est pas une reprise.
(:test)
function essaiPausesDeSortie(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var x = new SortieEssai(2);
    var e = x.e;
    var rien = [] as Array<Number>;
    x.reponse(x.enTel(0, ENR_COURS, rien, {}));
    x.accuser();
    x.passer(28);
    // Au téléphone.
    var pause = [CMD_PAUSE, 30000] as Array<Number>;
    e.vibrations = 0;
    var bien = SortieEssai.est(x.reponse(x.enTel(0, ENR_PAUSE, pause, {})), "ek", ENR_PAUSE, pause) && e.etat == EN_PAUSE && e.vibrations == 1;
    e.enregistre = false;
    e.essais = 0;
    e.recaler();
    e.passer(120);
    bien = bien && e.essais == 0 && e.alertes == 0 && e.etat == EN_PAUSE;
    // Reprise au poignet : dite, et la pause redite n'y fait rien.
    x.passer(10);
    var reprise = [CMD_REPRENDRE, 40000] as Array<Number>;
    bien = bien && SortieEssai.est(x.appuyer(), "en", ENR_COURS, reprise) && e.etat == EN_COURS && e.essais == 1;
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_PAUSE, pause, {})), "en", ENR_COURS, reprise) && e.etat == EN_COURS && e.depart.aDire;
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_COURS, reprise, {})), "ek", ENR_COURS, reprise) && !e.depart.aDire;
    // La montre arrête la session d'elle-même, puis la relance : rien n'en est dit.
    e.enregistre = false;
    e.recaler();
    e.passer(10);
    bien = bien && e.enregistreVraiment() && SortieEssai.pareil(e.depart.pause, reprise) && !e.depart.aDire && e.intention() == ENR_COURS;
    e.tomber();
    bien = bien && e.enregistrementPerdu() && e.intention() == ENR_COURS && x.passer(60).size() == 0;
    e.accepte = true;
    e.enregistrerIci();
    bien = bien && SortieEssai.pareil(e.depart.pause, reprise) && !e.depart.aDire;
    // Pause au poignet, téléphone hors de portée : gardée, dite à son retour.
    e.demarrerOuPause();
    x.l.portee = false;
    bien = bien && x.passer(40).size() == 0;
    x.l.portee = true;
    var retour = x.passer(1);
    bien = bien && retour.size() == 1 && SortieEssai.est(retour[0], "en", ENR_PAUSE, [CMD_PAUSE, 100000] as Array<Number>);
    x.accuser();
    // Reprise puis nouvelle pause au téléphone, apprises ensemble.
    e.vibrations = 0;
    bien = bien && x.reponse(x.enTel(0, ENR_COURS, [CMD_REPRENDRE, 150000] as Array<Number>, {})) != null && e.etat == EN_COURS && e.vibrations == 1;
    // Pause puis fin, apprises ensemble : la session d'ici continue.
    var finie = [CMD_PAUSE, 160000] as Array<Number>;
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_AUCUN, finie, {})), "ek", ENR_AUCUN, finie) && e.etat == EN_COURS && x.passer(60).size() == 0;
    x.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// La fin du téléphone, ou son refus de partir, n'arrête rien ici : l'écran le dit quelques secondes, le poignet une fois. Un
// départ que la montre refuse ne retient pas le téléphone.
(:test)
function essaiFinDuTelephone(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var x = new SortieEssai(2);
    var e = x.e;
    var rien = [] as Array<Number>;
    x.reponse(x.enTel(0, ENR_COURS, rien, {}));
    x.accuser();
    e.vibrations = 0;
    var bien = e.bandeauTelephone() == null && SortieEssai.est(x.reponse(x.enTel(0, ENR_AUCUN, rien, {})), "ek", ENR_AUCUN, rien);
    bien = bien && e.etat == EN_COURS && e.vibrations == 1 && e.bandeauTelephone() == :absent;
    x.reponse(x.enTel(0, ENR_AUCUN, rien, {}));
    e.attendreTelephone(System.getTimer() + 60000);
    bien = bien && e.vibrations == 1 && x.passer(60).size() == 0;
    x.finir();
    Application.Storage.deleteValue(CLE_DERNIERE_FIN);
    // Jamais parti : dit après le temps de se préparer.
    var y = new SortieEssai(0);
    y.e.activite = FAMILLE_VELO;
    y.e.accepte = false;
    bien = bien && SortieEssai.est(y.appuyer(), "en", ENR_COURS, rien) && !y.e.enregistreVraiment();
    y.reponse(y.enTel(0, ENR_AUCUN, rien, {}));
    y.e.vibrations = 0;
    y.e.attendreTelephone(System.getTimer() + 1000);
    // En pause, puis à la reprise, il n'a pas encore répondu : rien n'est dit.
    y.e.mettreEnPause();
    y.e.depart.noterPause(CMD_PAUSE, y.e.msEssai);
    y.reponse(y.enTel(0, ENR_AUCUN, y.e.depart.pause, {}));
    y.e.vibrations = 0;
    y.e.attendreTelephone(System.getTimer() + 60000);
    y.e.demarrerOuPause();
    y.e.vibrations = 0;
    y.e.attendreTelephone(System.getTimer() + 60000);
    bien = bien && y.e.vibrations == 0 && y.e.bandeauTelephone() == null;
    y.reponse(y.enTel(0, ENR_AUCUN, y.e.depart.pause, {}));
    y.e.attendreTelephone(System.getTimer() + TELEPHONE_PREPARE_MS);
    bien = bien && y.e.vibrations == 1 && y.e.etat == EN_COURS;
    y.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Un timer lancé en route, ou avec la session : lui seul parle, jusqu'à la fin de la session. Une séance choisie sur « Prêt »
// ne part pas avec une sortie du téléphone ; choisie dans le menu resté ouvert, elle part tout de suite.
(:test)
function essaiSortieEtTimer(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var rien = [] as Array<Number>;
    var x = new SortieEssai(2);
    var e = x.e;
    e.timer.retenirSeances([["A", [[1, 3, 30, 20]]]]);
    e.timer.choisie = e.timer.seances[0];
    x.reponse(x.enTel(0, ENR_COURS, rien, { "a" => SortieEssai.COURSE }));
    x.accuser();
    var bien = e.etat == EN_COURS && !e.timer.actif() && e.timer.choisie == null && !e.parLeTimer();
    // Le menu des séances de « Prêt », resté ouvert : « sans timer » n'y fait rien. Une séance y part (choisirDansMenuTimer) ;
    // ce qu'il fait, sans l'écran ni la vraie liaison.
    choisirDansMenuTimer(e, :sans, true);
    bien = bien && !e.timer.actif() && e.timer.choisie == null;
    e.timer.lancer(e.timer.seances[0]);
    e.relierAuTimer();
    // Un timer court déjà : la séance ne le remplace pas.
    var enCours = e.timer.course;
    choisirDansMenuTimer(e, e.timer.seances[0], true);
    bien = bien && e.timer.course == enCours && e.timer.choisie == null;
    var m = x.l.apres(1);
    bien = bien && m != null && "tm".equals(m["t"]) && m["r"] == 1 && "running".equals(m["a"]);
    e.demarrerOuPause();
    bien = bien && e.etat == EN_PAUSE && e.depart.pause.size() == 0 && (e.timer.course as CourseTimer).pauseEnr[0] == CMD_PAUSE;
    // Un « en » du téléphone croisé en route : accusé sans la pause, qui n'est pas suivie par ce chemin.
    e.demarrerOuPause();
    var perdue = [CMD_PAUSE, 20000] as Array<Number>;
    bien = bien && SortieEssai.est(x.reponse(x.enTel(0, ENR_PAUSE, perdue, {})), "ek", ENR_PAUSE, rien) && e.etat == EN_COURS;
    e.timer.commander(CMD_ARRETER);
    e.timer.aDire = false;
    bien = bien && x.passer(120).size() == 0 && e.parLeTimer();
    // Finie : le timer l'a dit, pas la sortie ; la fin est gardée quand même.
    e.supprimer();
    bien = bien && !e.depart.aDire && x.passer(5).size() == 0 && new Enregistreur().depart.finMs != null;
    x.finir();
    Application.Storage.deleteValue(CLE_DERNIERE_FIN);
    // La séance partie avec la session, au poignet.
    var y = new SortieEssai(0);
    y.e.activite = FAMILLE_ENTRAINEMENT;
    y.e.timer.retenirSeances([["A", [[1, 3, 30, 20]]]]);
    y.e.timer.choisie = y.e.timer.seances[0];
    y.e.demarrerOuPause();
    bien = bien && y.e.parLeTimer() && y.passer(30).size() == 0;
    // Arrêté d'abord : la fin de la session l'enverrait sinon par la vraie liaison, où le simulateur se fige.
    y.e.timer.commander(CMD_ARRETER);
    y.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// Le vent ou les vagues déjà retenus sur « Prêt » restent quand le téléphone lance une activité qui les saisit aussi ; sinon
// ils s'oublient. La liste d'ici pleine, la session part pour la famille de l'activité.
(:test)
function essaiDirectionGardee(logger as Logger) as Boolean {
    var garde = new ListesGardees();
    var rien = [] as Array<Number>;
    var bateau = ["bateau", "Bateau", 10, 0x2F6FD6] as Array<String or Number>;
    // Famille sur « Prêt », phase, activité du téléphone, direction attendue.
    var cas = [
        [FAMILLE_VOILE, :pret, bateau, 240], [FAMILLE_SURF, :pret, SortieEssai.SURF, 240], [FAMILLE_VOILE, :pret, SortieEssai.SURF, null],
        [FAMILLE_SURF, :pret, bateau, null], [FAMILLE_VOILE, :pret, SortieEssai.COURSE, null], [FAMILLE_VOILE, :activite, bateau, null]
    ] as Array<[Number, Symbol, Array<String or Number>, Number or Null]>;
    var bien = true;
    for (var i = 0; i < cas.size(); i++) {
        var c = cas[i];
        var x = new SortieEssai(2);
        x.e.activite = c[0];
        x.e.saisirDirection(240);
        x.e.ouverture.phase = c[1];
        x.reponse(x.enTel(0, ENR_COURS, rien, { "a" => c[2] }));
        bien = bien && x.e.departs == 1 && x.e.directionSaisie() == c[3] && x.e.activiteCourante().codeFit == c[2][2];
        x.finir();
        Application.Storage.deleteValue(CLE_DERNIERE_FIN);
        if (!bien) {
            logger.error("cas " + i);
            break;
        }
    }
    var pleine = [] as Array<Object>;
    for (var i = 0; i < RECUES_MAX; i++) {
        pleine.add(["a" + i, "A" + i, 20, 0]);
    }
    retenirActivites(pleine);
    var y = new SortieEssai(2);
    y.reponse(y.enTel(0, ENR_COURS, rien, { "a" => ["gravel", "Gravel", 40, 0x67AC6C] }));
    bien = bien && y.e.etat == EN_COURS && y.e.activite == FAMILLE_VELO;
    y.finir();
    garde.rendre();
    Test.assert(bien);
    return true;
}

// « Général », qui retient ce qu'il a dit du téléphone.
(:test)
class TelephoneEssai extends EcranVitesse {
    var dits as Array<Symbol> = [] as Array<Symbol>;

    function initialize() {
        EcranVitesse.initialize();
    }

    function dessinerTelephone(dc as Dc, palette as Palette, g as Gabarit, quoi as Symbol) as Void {
        dits.add(quoi);
        EcranVitesse.dessinerTelephone(dc, palette, g, quoi);
    }
}

// Le bandeau du téléphone passe après tous les autres : pause, question de la pause, montre qui n'enregistre pas, GPS perdu.
(:test)
function essaiBandeauDuTelephone(logger as Logger) as Boolean {
    var reglages = System.getDeviceSettings();
    var image = Graphics.createBufferedBitmap({ :width => reglages.screenWidth, :height => reglages.screenHeight }).get() as Graphics.BufferedBitmap;
    var dc = image.getDc();
    var palette = new Palette();
    var ecran = new TelephoneEssai();
    var e = EnregistreurMuet.enCours();
    e.gps.recevoir(Time.now().value(), true);
    ecran.dessiner(dc, e, palette);
    Test.assert(ecran.dits.size() == 0);
    e.depart.annoncer(:ouvrir, System.getTimer());
    ecran.dessiner(dc, e, palette);
    e.depart.annoncer(:absent, System.getTimer());
    ecran.dessiner(dc, e, palette);
    Test.assert(ecran.dits.size() == 2 && ecran.dits[0] == :ouvrir && ecran.dits[1] == :absent);
    ecran.pauseDemandee = true;
    ecran.dessiner(dc, e, palette);
    ecran.pauseDemandee = false;
    e.tomber();
    e.depart.annoncer(:absent, System.getTimer());
    ecran.dessiner(dc, e, palette);
    e.enregistre = true;
    e.passer(1);
    e.gps.recevoir(Time.now().value() - 3600, true);
    ecran.dessiner(dc, e, palette);
    Test.assert(e.gpsPerdu());
    e.gps.recevoir(Time.now().value(), true);
    e.mettreEnPause();
    ecran.dessiner(dc, e, palette);
    Test.assert(ecran.dits.size() == 2);
    // Le même bandeau, la session reprise : lui seul restait à dire.
    e.reprendre();
    ecran.dessiner(dc, e, palette);
    Test.assert(ecran.dits.size() == 3);
    return true;
}

// --- Le journal des timers dans le fichier de la session, et la vitesse de « Timer » (élément 355). ---

(:test)
class PlancheTimer {

    // 2 × 30 s / 20 s : travail de 3 à 33 s, repos jusqu'à 53 s, travail jusqu'à 83 s.
    static function course() as CourseTimer {
        return new CourseTimer(1000000000000l, "", [[1, 2, 30, 20]] as Array<Array<Number>>);
    }

    // Des positions tous les pasS, de deS à aS secondes après le départ du timer, à cette vitesse (m/s).
    static function courir(v as VitesseRepetition, c as CourseTimer, deS as Number, aS as Number, pasS as Number, vitesse as Float) as Void {
        for (var t = deS; t <= aS; t += pasS) {
            c.calculer(t * 1000);
            v.ajouter(c, 1000 + t, 50000 + t * 1000, vitesse * pasS);
        }
    }

    // Vrai si le journal commence par ces mots et n'a plus ensuite que des mots absents, sur nbMots.
    static function commencePar(mots as Array<Number>, attendus as Array<Number>, nbMots as Number) as Boolean {
        for (var i = 0; i < mots.size(); i++) {
            if (mots[i] != (i < attendus.size() ? attendus[i] : 0xFFFF)) {
                return false;
            }
        }
        return mots.size() == nbMots;
    }
}

// Le journal, mot par mot : la même liste est relue par src/recording/watchTimer.test.ts (JOURNAL), les deux côtés
// parlent donc le même format.
(:test)
function essaiJournalDesTimers(logger as Logger) as Boolean {
    Test.assert(PlancheTimer.commencePar(journalDesTimers([] as Array<CourseTimer>, JOURNAL_MOTS), [1, 0, 0] as Array<Number>, 96));
    var a = new CourseTimer(1700000000250l, "A", [[0, 1, 60], [1, 3, 30, 20]] as Array<Array<Number>>);
    a.fusionner([CMD_PAUSE, 5000, CMD_REPRENDRE, 9000, CMD_PASSER, 70000] as Array<Number>);
    var b = new CourseTimer(1700000200000l, "B", [[1, 2, 15, 0]] as Array<Array<Number>>);
    var attendus = [
        1, 2, 0,
        2, 3, 25939, 61696, 250, 101, 60, 3, 30, 20, 0, 5000, 16384, 9000, 32769, 4464,
        1, 0, 25939, 61896, 0, 2, 15, 0
    ] as Array<Number>;
    var mots = journalDesTimers([a, b] as Array<CourseTimer>, JOURNAL_MOTS);
    logger.debug("journal " + mots);
    Test.assert(PlancheTimer.commencePar(mots, attendus, 96));
    return true;
}

// Faute de place : la commande de trop devient « arrêter » à son instant ; un timer qui ne tient pas est omis et compté,
// le suivant garde sa chance.
(:test)
function essaiJournalPlein(logger as Logger) as Boolean {
    var a = new CourseTimer(1700000000250l, "A", [[1, 3, 30, 20]] as Array<Array<Number>>);
    a.fusionner([CMD_PAUSE, 5000, CMD_REPRENDRE, 9000, CMD_PASSER, 70000] as Array<Number>);
    Test.assert(PlancheTimer.commencePar(journalDesTimers([a] as Array<CourseTimer>, 16),
        [1, 1, 0, 1, 2, 25939, 61696, 250, 3, 30, 20, 0, 5000, 0xC000, 9000] as Array<Number>, 16));
    // Aucune place pour ses commandes : écrit sans elles, il mentirait.
    Test.assert(PlancheTimer.commencePar(journalDesTimers([a] as Array<CourseTimer>, 12), [1, 0, 1] as Array<Number>, 12));
    var b = new CourseTimer(1700000200000l, "B", [[1, 2, 15, 0]] as Array<Array<Number>>);
    Test.assert(PlancheTimer.commencePar(journalDesTimers([a, b] as Array<CourseTimer>, 12),
        [1, 1, 1, 1, 0, 25939, 61896, 0, 2, 15, 0] as Array<Number>, 12));
    // La plus longue séance permise, 20 blocs et cent commandes : jamais plus de mots que le champ.
    var blocs = [] as Array<Array<Number>>;
    for (var i = 0; i < 20; i++) {
        blocs.add([1, 99, 30, 20]);
    }
    var longue = new CourseTimer(1700000000250l, "", blocs);
    for (var i = 0; i < 100; i++) {
        longue.fusionner([i % 2, 1000 * i] as Array<Number>);
    }
    var mots = journalDesTimers([longue] as Array<CourseTimer>, JOURNAL_MOTS);
    Test.assert(mots.size() == 96 && mots[1] == 1 && mots[4] == 14 && mots[3 + 5 + 60 + 26] == 0xC000 && mots[3 + 5 + 60 + 27] == 13000);
    // Un instant hors de portée : « arrêter » au dernier instant qui s'écrit.
    var tard = motsDesCommandes([CMD_PASSER, 0x40000000, CMD_PASSER, 0x40000001] as Array<Number>, 5) as Array<Number>;
    Test.assert(tard.size() == 2 && tard[0] == 0xFFFF && tard[1] == 0xFFFF);
    return true;
}

// Les timers d'une session : celui qui court déjà à son départ en est, celui qui est fini non ; un timer remplacé s'arrête
// là ; une commande du téléphone arrivée en retard y prend sa place ; une séance « Timer » (k) n'en est pas.
(:test)
function essaiTimersDeLaSession(logger as Logger) as Boolean {
    var e = EnregistreurEssai.enTimer();
    var s = e.timer;
    s.commencerSession();
    Test.assert(s.journalAEcrire && s.pourLeJournal().size() == 1);
    s.journalAEcrire = false;
    var liaison = new LiaisonEssai(e);
    var premier = s.course as CourseTimer;
    // Le téléphone a passé une phase, sa commande n'arrive que maintenant ; redite, elle ne refait rien écrire.
    var enRetard = EnregistreurEssai.duTelephone(e, [CMD_PASSER, 0] as Array<Number>, {} as Dictionary);
    liaison.recevoir(enRetard);
    Test.assert(s.journalAEcrire && journalDesTimers(s.pourLeJournal(), 96)[4] == 1);
    s.journalAEcrire = false;
    liaison.recevoir(enRetard);
    Test.assert(!s.journalAEcrire);
    // Un timer du téléphone, plus récent, le remplace : arrêté au départ de l'autre.
    s.recevoir(premier.departMs + 1, "B", [[1, 2, 15, 0]] as Array<Array<Number>>, [] as Array<Number>, null);
    var courses = s.pourLeJournal();
    Test.assert(s.journalAEcrire && courses.size() == 2 && courses[0] == premier);
    Test.assert(premier.commandes.size() == 4 && premier.commandes[2] == CMD_ARRETER && premier.commandes[3] == 1);
    // Une séance « Timer » du téléphone.
    s.recevoir(premier.departMs + 2, "C", [[1, 2, 15, 0]] as Array<Array<Number>>, [] as Array<Number>, null);
    var muscu = s.course as CourseTimer;
    Test.assert(muscu.auJournal && s.pourLeJournal().size() == 3);
    liaison.recevoir({
        "t" => "tm", "i" => [(muscu.departMs / 1000).toNumber(), (muscu.departMs % 1000).toNumber()], "n" => "C",
        "w" => [[1, 2, 15, 0]], "c" => [], "r" => 0, "e" => 0, "k" => 1
    } as Dictionary);
    Test.assert(!muscu.auJournal && s.pourLeJournal().size() == 2);
    // La session d'après repart de zéro : le timer arrêté reste montré, hors de son journal.
    s.lancer(s.seances[0]);
    s.commander(CMD_ARRETER);
    s.commencerSession();
    Test.assert(s.course != null && s.pourLeJournal().size() == 0);
    s.taire();
    return true;
}

// Le départ d'un timer du téléphone, écrit à l'heure de la montre : celle des points de son fichier.
(:test)
function essaiHeureDeLaMontre(logger as Logger) as Boolean {
    var h = new Horloge();
    Test.assert(h.aLaMontre(123456l) == 123456l);
    h.lireMontre(100000, 0);
    Test.assert(h.aLaMontre(100005000l) == 100005000l);
    // Le téléphone avance de 7 secondes ; l'heure de la montre est ensuite corrigée de 3.
    h.lireTelephone(100008000l, 900, 1100);
    Test.assert(h.maintenant(1000) == 100008000l && h.aLaMontre(100008000l) == 100001000l);
    h.lireMontre(100013, 10000);
    Test.assert(h.maintenant(1000) == 100008000l && h.aLaMontre(100008000l) == 100004000l);
    return true;
}

// La moyenne d'une répétition ne dépend pas de la cadence des positions, ni de l'endroit où tombe le changement de phase.
(:test)
function essaiMoyenneDeRepetition(logger as Logger) as Boolean {
    var pas = [1, 2, 4, 7] as Array<Number>;
    for (var i = 0; i < pas.size(); i++) {
        var v = new VitesseRepetition();
        var c = PlancheTimer.course();
        PlancheTimer.courir(v, c, 0, 31, pas[i], 4.0f);
        // Pendant le premier travail, rien à dire.
        Test.assert(v.moyenne(c, REPETITION_PART_MIN) == null);
        PlancheTimer.courir(v, c, 31 / pas[i] * pas[i] + pas[i], 48, pas[i], 4.0f);
        Planche.verifierProche(logger, "pas de " + pas[i] + " s", v.moyenne(c, 0.9f), 4.0f, 0.01f);
    }
    // Une seconde de positions, 4 m/s au travail et 1 m/s au repos : seul le travail compte.
    var v = new VitesseRepetition();
    var c = PlancheTimer.course();
    PlancheTimer.courir(v, c, 0, 33, 1, 4.0f);
    PlancheTimer.courir(v, c, 34, 50, 1, 1.0f);
    Planche.verifierProche(logger, "travail seul", v.moyenne(c, 1.0f), 4.0f, 0.01f);
    // Un pas de 6 s à 2 m/s, à cheval sur la fin du travail : sa moitié seulement. (27 s à 4 m/s, 3 s à 2 m/s.)
    v = new VitesseRepetition();
    c = PlancheTimer.course();
    PlancheTimer.courir(v, c, 0, 30, 1, 4.0f);
    PlancheTimer.courir(v, c, 36, 36, 6, 2.0f);
    Planche.verifierProche(logger, "pas a cheval", v.moyenne(c, 1.0f), 3.8f, 0.01f);
    // La répétition suivante prend sa place.
    PlancheTimer.courir(v, c, 37, 83, 1, 5.0f);
    Planche.verifierProche(logger, "seconde repetition", v.moyenne(c, 0.9f), 5.0f, 0.01f);
    Test.assert(c.etat == TIMER_FINI);
    // Deux positions livrées ensemble, une fois sur deux : rien ne manque.
    v = new VitesseRepetition();
    c = PlancheTimer.course();
    for (var t = 1; t <= 40; t++) {
        var recue = (t + 1) / 2 * 2;
        c.calculer(recue * 1000);
        v.ajouter(c, 1000 + t, recue * 1000, 4.0f);
    }
    Planche.verifierProche(logger, "par deux", v.moyenne(c, 0.9f), 4.0f, 0.01f);
    return true;
}

// « Passer », la pause du timer, celle de l'enregistrement et les trous du GPS n'entrent pas dans la moyenne.
(:test)
function essaiMoyenneInterrompue(logger as Logger) as Boolean {
    // « Passer » après 10 s de travail : la moyenne de ces 10 s, déjà complète.
    var v = new VitesseRepetition();
    var c = PlancheTimer.course();
    PlancheTimer.courir(v, c, 0, 13, 1, 4.0f);
    Test.assert(c.commander(CMD_PASSER, 13400));
    var phase = dernierTravail(c.blocs, c.ecouleMs);
    Test.assert(phase != null && phase.debutMs == 3000 && c.travailFaitMs(phase) == 10400);
    PlancheTimer.courir(v, c, 14, 20, 1, 1.0f);
    Planche.verifierProche(logger, "passer", v.moyenne(c, 0.9f), 4.0f, 0.01f);
    // Pause du timer pendant le travail, à l'arrêt ; le reste est entier.
    v = new VitesseRepetition();
    c = PlancheTimer.course();
    PlancheTimer.courir(v, c, 0, 13, 1, 4.0f);
    c.commander(CMD_PAUSE, 13000);
    PlancheTimer.courir(v, c, 14, 40, 1, 0.0f);
    c.commander(CMD_REPRENDRE, 40000);
    PlancheTimer.courir(v, c, 41, 65, 1, 4.0f);
    Planche.verifierProche(logger, "pause", v.moyenne(c, 1.0f), 4.0f, 0.01f);
    // Enregistrement en pause (couper) : le pas de la reprise ne compte pas.
    v = new VitesseRepetition();
    c = PlancheTimer.course();
    PlancheTimer.courir(v, c, 0, 20, 1, 4.0f);
    v.couper();
    PlancheTimer.courir(v, c, 25, 40, 1, 4.0f);
    Planche.verifierProche(logger, "enregistrement", v.moyenne(c, 0.5f), 4.0f, 0.01f);
    Test.assert(v.moyenne(c, 0.9f) == null);
    // Un trou de 14 s laisse 16 s sur 30, un trou de 16 s n'en laisse que 14.
    for (var trou = 14; trou <= 16; trou += 2) {
        v = new VitesseRepetition();
        c = PlancheTimer.course();
        PlancheTimer.courir(v, c, 0, 10, 1, 4.0f);
        PlancheTimer.courir(v, c, 10 + trou, 40, 1, 4.0f);
        var ms = v.moyenne(c, REPETITION_PART_MIN);
        Test.assert(trou == 14 ? Planche.proche(ms, 4.0f, 0.01f) : ms == null);
    }
    // Aucune position, ou celles d'un autre timer.
    v = new VitesseRepetition();
    c.calculer(40000);
    Test.assert(v.moyenne(c, 0.0f) == null);
    PlancheTimer.courir(v, c, 0, 40, 1, 4.0f);
    var autre = new CourseTimer(1000000500000l, "", c.blocs);
    autre.calculer(40000);
    Test.assert(v.moyenne(c, 0.5f) != null && v.moyenne(autre, 0.0f) == null);
    return true;
}

// Ce que « Timer » met au milieu, pour chaque état.
(:test)
function essaiMilieuDuTimer(logger as Logger) as Boolean {
    var c = new CourseTimer(1l, "", [[0, 0, 60], [0, 1, 60], [1, 2, 30, 20], [0, 1, 60], [0, 2, 60]] as Array<Array<Number>>);
    // Instant, ce qui est attendu : départ, échauffement, récupération sans travail avant elle, travail, repos, travail,
    // récupération, retour au calme.
    var cas = [
        [1000, :temps], [10000, :vitesse], [70000, :vitesse], [130000, :vitesse], [160000, :moyenne], [180000, :vitesse],
        [210000, :moyenne], [270000, :vitesse]
    ] as Array<[Number, Symbol]>;
    for (var i = 0; i < cas.size(); i++) {
        c.calculer(cas[i][0]);
        var phase = phaseA(c.blocs, c.ecouleMs) as PhaseTimer;
        Test.assert(milieuDuTimer(c, phase, EN_COURS, true) == cas[i][1]);
        // Sans position (salle), sans session ou en pause : l'écran du temps.
        Test.assert(milieuDuTimer(c, phase, EN_COURS, false) == :temps);
        Test.assert(milieuDuTimer(c, phase, EN_PAUSE, true) == :temps && milieuDuTimer(c, phase, AVANT_DEPART, true) == :temps);
    }
    c.auJournal = false;
    Test.assert(milieuDuTimer(c, phaseA(c.blocs, c.ecouleMs) as PhaseTimer, EN_COURS, true) == :temps);
    c.auJournal = true;
    c.commander(CMD_PAUSE, 270000);
    Test.assert(milieuDuTimer(c, phaseA(c.blocs, c.ecouleMs) as PhaseTimer, EN_COURS, true) == :temps);
    return true;
}
