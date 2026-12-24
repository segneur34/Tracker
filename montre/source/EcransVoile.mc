import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Écrans « VMG » (classe EcranVent, nom :vent pour le code et l'outil) et « Pumping », dessinés d'après la planche des
// écrans, nourris par MesuresVoile. « VMG » montre le vent saisi aux boutons et ce qui en est tiré
// (Enregistreur.voileCourante). « Pumping » n'a pas encore de calcul : sa
// classe est annotée (:debug), la construction pour la montre ne la porte pas, et seule la démonstration le montre
// (ecransOfferts, TrackerVue.mc).

// Une flèche pleine dans la case (x, y, largeur, hauteur), pointe en haut si sens vaut 1, en bas s'il vaut -1 : la
// tête occupe la moitié de la hauteur, le fût les deux cinquièmes de la largeur.
function dessinerFlecheVmg(dc as Dc, x as Number, y as Number, largeur as Number, hauteur as Number, sens as Number) as Void {
    var cx = x + largeur / 2;
    var demiFut = largeur / 5;
    var pointe = sens > 0 ? y : y + hauteur;
    var epaules = y + hauteur / 2;
    var bout = sens > 0 ? y + hauteur : y;
    dc.fillPolygon([
        [cx, pointe],
        [x + largeur, epaules],
        [cx + demiFut, epaules],
        [cx + demiFut, bout],
        [cx - demiFut, bout],
        [cx - demiFut, epaules],
        [x, epaules]
    ] as Array<Point2D>);
}

// Écran « VMG » : la VMG moyenne des 30 dernières secondes en très grand, suivie d'une flèche vers le haut quand on
// remonte au vent, vers le bas quand on descend ; en haut à gauche la VMG max des 30 dernières secondes dans le même
// sens (comme le max de l'écran « Général »), en haut à droite la direction du vent et son origine ; vent inconnu, le mot
// à la place des chiffres du haut ; en bas l'angle au vent et l'amure ; le repère d'où vient le vent, par rapport à
// l'avant de la planche (le haut de l'écran), sur le bord du cadran, sans rond de fréquence cardiaque ici.
class EcranVent extends EcranDonnees {

    function initialize() {
        EcranDonnees.initialize();
    }

    function nom() as Symbol {
        return :vent;
    }

    function nomAffiche() as String {
        return WatchUi.loadResource(Rez.Strings.NomVent) as String;
    }

    // VMG, angle au vent et amure recalculés une fois par dessin, avant les parties qui les lisent dans voile.
    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        enregistreur.voileCourante();
        EcranDonnees.dessiner(dc, enregistreur, palette);
    }

    function dessinerHautGauche(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var v = enregistreur.voile;
        if (!v.ventConnu()) {
            // Vent inconnu : le mot seul, à la place des chiffres du haut.
            var texte = WatchUi.loadResource(Rez.Strings.VentInconnu) as String;
            var w = dc.getWidth();
            var h = dc.getHeight();
            var police = policeTexte(dc, texte, w * 70 / 100, Graphics.getFontAscent(palette.moyens));
            palette.prendreEncre(dc);
            ecrireSurLigne(dc, w / 2, h * g.hautValeur / 100, police, texte, Graphics.TEXT_JUSTIFY_CENTER);
            return;
        }
        // Le max des 30 dernières secondes, à la place et dans la forme du max de l'écran « Général ».
        dessinerHaut(dc, palette, g, WatchUi.loadResource(Rez.Strings.Max30s) as String, formaterNoeuds(v.vmgMaxMs, palette.separateur));
    }

    // Le repère du vent (dessinerRepereVent, EcranCouleur.mc) ; en face du max, la direction du vent et son origine, en
    // plus petit (le vent saisi est connu de celui qui l'a tapé).
    function dessinerHautDroite(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var v = enregistreur.voile;
        dessinerRepereVent(dc, palette, angleDuRepere(v.angleAuVentDeg, v.amure));
        if (!v.ventConnu()) {
            return;
        }
        var w = dc.getWidth();
        var x = w * (100 - g.hautX) / 100;
        ecrireLibelle(dc, palette, g, x, WatchUi.loadResource(v.origineVent == :calcule ? Rez.Strings.VentCalcule : Rez.Strings.VentSaisi) as String, Graphics.TEXT_JUSTIFY_RIGHT);
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, x, dc.getHeight() * g.hautValeur / 100, palette.lettresMoyennes(dc), formaterDegres(v.directionVentDeg, true), Graphics.TEXT_JUSTIFY_RIGHT);
    }

    // La VMG moyenne des 30 dernières secondes, et à sa droite une colonne de la hauteur des chiffres : la flèche en
    // haut, le mot « VMG », « moy » en bas. La même disposition pour deux et trois chiffres : la
    // flèche ne change jamais de place par rapport à la colonne, et le nombre et sa colonne sont centrés ensemble, comme
    // la vitesse et son unité. Le max du haut est dans le même sens que cette flèche.
    function dessinerMilieu(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var v = enregistreur.voile;
        var valeur = formaterNoeuds(v.vmgMs, palette.separateur);
        if (valeur.equals(MANQUANT)) {
            dessinerCentre(dc, palette, g, valeur, palette.noeuds);
            return;
        }
        var w = dc.getWidth();
        var base = dc.getHeight() * g.centreBase / 100;
        var hauteur = Graphics.getFontAscent(palette.grands);
        var mot = WatchUi.loadResource(Rez.Strings.Vmg) as String;
        // « moy » seul : la fenêtre de 30 s se lit dans « max sur 30 s », juste au-dessus ; « moy 30 s » ne tient pas dans
        // le cadran à côté de trois chiffres.
        var fenetre = WatchUi.loadResource(Rez.Strings.VmgMoyenne) as String;
        var policeMot = policeUnite(dc, palette, mot);
        var espace = hauteur * 6 / 100;
        // La hauteur au-dessus de la ligne de base des polices du système compte un interligne : les lettres n'en
        // occupent qu'environ les deux tiers. De bas en haut : la fenêtre, le mot, la flèche jusqu'au haut des chiffres.
        var baseMot = base - Graphics.getFontAscent(Graphics.FONT_XTINY) * 70 / 100 - espace;
        var hauteurFleche = baseMot - Graphics.getFontAscent(policeMot) * 70 / 100 - espace - (base - hauteur);
        if (hauteurFleche < hauteur * 25 / 100) {
            hauteurFleche = hauteur * 25 / 100;
        }
        var largeurFleche = hauteurFleche * 75 / 100;
        var ecart = w * 2 / 100;
        var largeurNombre = dc.getTextWidthInPixels(valeur, palette.grands);
        var largeurColonne = dc.getTextWidthInPixels(fenetre, Graphics.FONT_XTINY);
        if (dc.getTextWidthInPixels(mot, policeMot) > largeurColonne) {
            largeurColonne = dc.getTextWidthInPixels(mot, policeMot);
        }
        if (largeurFleche > largeurColonne) {
            largeurColonne = largeurFleche;
        } else if (largeurFleche < largeurColonne * 80 / 100) {
            // Flèche basse : élargie à la colonne, pour rester lisible.
            largeurFleche = largeurColonne * 80 / 100;
        }
        var gauche = w / 2 - (largeurNombre + ecart + largeurColonne) / 2;
        var xColonne = gauche + largeurNombre + ecart;
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, gauche, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_LEFT);
        var sens = sensFleche(v.remonte);
        if (sens != 0) {
            dessinerFlecheVmg(dc, xColonne, base - hauteur, largeurFleche, hauteurFleche, sens);
        }
        ecrireSurLigne(dc, xColonne, baseMot, policeMot, mot, Graphics.TEXT_JUSTIFY_LEFT);
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, xColonne, base, Graphics.FONT_XTINY, fenetre, Graphics.TEXT_JUSTIFY_LEFT);
    }

    function dessinerPied(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var v = enregistreur.voile;
        var angle = formaterDegres(v.angleAuVentDeg, false);
        var amure = texteAmure(v.amure, WatchUi.loadResource(Rez.Strings.Tribord) as String, WatchUi.loadResource(Rez.Strings.Babord) as String);
        var w = dc.getWidth();
        var base = dc.getHeight() * g.basBase / 100;
        if (!v.ventConnu()) {
            // Vent inconnu : l'invitation à le saisir (au menu, appui long du bouton du milieu à gauche).
            var aide = WatchUi.loadResource(Rez.Strings.AideSaisirVent) as String;
            var police = policeTexte(dc, aide, w * 60 / 100, Graphics.getFontAscent(palette.moyens));
            palette.prendreEncreDouce(dc);
            ecrireSurLigne(dc, w / 2, base, police, aide, Graphics.TEXT_JUSTIFY_CENTER);
            return;
        }
        var lettres = palette.lettresMoyennes(dc);
        palette.prendreEncre(dc);
        ecrireMixte(dc, w / 2, base, palette.moyens, lettres, decouperChiffres(angle + " · " + amure), Graphics.TEXT_JUSTIFY_CENTER);
    }
}

// Écran « Pumping » : la cadence de pumping en très grand, en coups par minute ; en haut la vitesse et la fréquence
// cardiaque ; en bas la durée de la session.
(:debug)
class EcranPumping extends EcranDonnees {

    function initialize() {
        EcranDonnees.initialize();
    }

    function nom() as Symbol {
        return :pumping;
    }

    function nomAffiche() as String {
        return WatchUi.loadResource(Rez.Strings.NomPumping) as String;
    }

    function dessinerHautGauche(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var vitesse = formaterNoeuds(enregistreur.vitesseDuMoment(), palette.separateur);
        if (!vitesse.equals(MANQUANT)) {
            vitesse += " " + palette.noeuds;
        }
        dessinerHaut(dc, palette, g, WatchUi.loadResource(Rez.Strings.LibelleVitesse) as String, vitesse);
    }

    // La cadence et son unité sur deux lignes à sa droite, centrées ensemble.
    function dessinerMilieu(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var valeur = formaterCadence(enregistreur.voile.cadenceParMin);
        if (valeur.equals(MANQUANT)) {
            dessinerCentre(dc, palette, g, valeur, "");
            return;
        }
        var w = dc.getWidth();
        var base = dc.getHeight() * g.centreBase / 100;
        var coups = WatchUi.loadResource(Rez.Strings.UniteCoups) as String;
        var parMin = WatchUi.loadResource(Rez.Strings.UniteParMinute) as String;
        var policeU = policeUnite(dc, palette, coups);
        var largeurU = dc.getTextWidthInPixels(coups, policeU);
        var largeurParMin = dc.getTextWidthInPixels(parMin, policeU);
        if (largeurParMin > largeurU) {
            largeurU = largeurParMin;
        }
        var ecart = w * 3 / 100;
        var largeur = dc.getTextWidthInPixels(valeur, palette.grands);
        var gauche = w / 2 - (largeur + ecart + largeurU) / 2;
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, gauche, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_LEFT);
        palette.prendreEncreDouce(dc);
        var xU = gauche + largeur + ecart;
        ecrireSurLigne(dc, xU, base, policeU, parMin, Graphics.TEXT_JUSTIFY_LEFT);
        ecrireSurLigne(dc, xU, base - dc.getFontHeight(policeU), policeU, coups, Graphics.TEXT_JUSTIFY_LEFT);
    }

    function dessinerPied(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var base = dc.getHeight() * g.basBase / 100;
        palette.prendreEncre(dc);
        ecrireMixte(dc, dc.getWidth() / 2, base, palette.moyens, palette.lettresMoyennes(dc), decouperChiffres(formaterDuree(enregistreur.dureeMs)), Graphics.TEXT_JUSTIFY_CENTER);
    }
}
