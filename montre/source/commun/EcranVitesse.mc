import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.WatchUi;

// Place des éléments d'un écran de données, en fractions de la largeur et de la hauteur de l'écran (en %), d'après la
// planche des écrans : tout en haut le nom de l'écran, en titre ; en haut à gauche un chiffre secondaire et son libellé,
// en haut à droite la fréquence cardiaque, au centre le chiffre principal, en bas deux chiffres de part et d'autre. Les
// tailles des chiffres viennent des polices de la famille d'écran (montre/polices.mjs), faites pour ces places.
class Gabarit {
    // Chiffre secondaire : bord gauche, ligne de base du libellé, ligne de base de la valeur.
    var hautX as Number;
    var hautLibelle as Number;
    var hautValeur as Number;
    // Chiffre principal : centre, ligne de base.
    var centreX as Number;
    var centreBase as Number;
    // Trait sous le chiffre principal : hauteur et marge de chaque côté.
    var traitY as Number;
    var traitMarge as Number;
    // Chiffres du bas : ligne de base.
    var basBase as Number;
    // Fréquence cardiaque dans un rond dessiné : coin et côté.
    var fcX as Number;
    var fcY as Number;
    var fcCote as Number;
    // Nom de l'écran, en titre : centre vertical de la pastille et hauteur au plus de ses lettres au-dessus de la ligne
    // de base.
    var nomY as Number;
    var nomHauteur as Number;

    // sousLeNom : vrai pour un écran de données, qui porte son nom en titre ; faux pour « Prêt », sans titre.
    function initialize(sousLeNom as Boolean) {
        hautX = 20;
        hautLibelle = 23;
        hautValeur = 36;
        centreX = 46;
        centreBase = 67;
        // Sous la queue de la virgule des grands chiffres.
        traitY = 76;
        traitMarge = 15;
        basBase = 87;
        // Sous le nom, le rond descend et s'écarte un peu vers la droite : à la place qu'il a sur « Prêt », il toucherait
        // le bas de la pastille.
        fcX = sousLeNom ? 61 : 59;
        fcY = sousLeNom ? 14 : 12;
        fcCote = 24;
        // Entre le repère de l'avant de l'écran « VMG » (1 à 5 %) et le libellé du haut (23 %), à côté du rond de la
        // fréquence cardiaque.
        nomY = 10;
        nomHauteur = 7;
    }
}

// Dessins communs aux écrans de données, et leur déroulé commun (dessiner) : le haut, la valeur du milieu, le trait,
// le bas et le nom de l'écran, en titre. En pause, pendant qu'une pause attend sa confirmation, quand la montre
// n'enregistre pas et quand le GPS est perdu, le même bandeau remplace la valeur du milieu sur tous les écrans ; de même,
// quelques secondes et après tous ceux-là, quand le téléphone n'enregistre pas la sortie. Chaque écran ne fournit que ses parties (dessinerHaut…, dessinerMilieu, dessinerPied,
// nomAffiche).
class EcranDonnees extends Ecran {

    function initialize() {
        Ecran.initialize();
    }

    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        var g = palette.gabarit(true);
        palette.effacer(dc);
        dessinerHautGauche(dc, enregistreur, palette, g);
        dessinerHautDroite(dc, enregistreur, palette, g);
        if (enregistreur.etat == EN_PAUSE) {
            dessinerPause(dc, palette, g, enregistreur.messageCourant());
        } else if (pauseDemandee) {
            dessinerPauseDemandee(dc, palette, g);
        } else if (enregistreur.enregistrementPerdu()) {
            dessinerNonEnregistre(dc, palette, g, enregistreur.timer.actif());
        } else if (enregistreur.gpsPerdu()) {
            dessinerGpsPerdu(dc, palette, g);
        } else {
            var telephone = enregistreur.bandeauTelephone();
            if (telephone != null) {
                dessinerTelephone(dc, palette, g, telephone);
            } else {
                dessinerMilieu(dc, enregistreur, palette, g);
            }
        }
        dessinerTrait(dc, palette, g);
        dessinerPied(dc, enregistreur, palette, g);
        dessinerNom(dc, enregistreur.activiteCourante().couleur, g, nomAffiche());
    }

    // En haut à gauche : le chiffre secondaire de l'écran.
    function dessinerHautGauche(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
    }

    // En haut à droite : la fréquence cardiaque, sauf sur un écran qui y met autre chose.
    function dessinerHautDroite(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        dessinerFrequence(dc, palette, g, enregistreur.fcBpm);
    }

    // Au milieu : la valeur principale de l'écran.
    function dessinerMilieu(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
    }

    // En bas, sous le trait.
    function dessinerPied(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
    }

    // Le nom de l'écran, montré en titre ; vide : pas de titre.
    function nomAffiche() as String {
        return "";
    }

    // Une unité sur deux lignes, ou un mot au-dessus d'une unité, à droite d'une valeur, dans la police de « nds ».
    function policeUnite(dc as Dc, palette as Palette, texte as String) as FontType {
        return policeTexte(dc, texte, dc.getWidth() * 20 / 100, Graphics.getFontAscent(palette.grands) * 32 / 100);
    }

    // La fréquence cardiaque, dans un rond dessiné en haut à droite.
    function dessinerFrequence(dc as Dc, palette as Palette, g as Gabarit, fc as Number or Null) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cote = w * g.fcCote / 100;
        var x = w * g.fcX / 100;
        var y = h * g.fcY / 100;
        palette.prendreEncreDouce(dc);
        dc.setPenWidth(2);
        dc.drawCircle(x + cote / 2, y + cote / 2, cote / 2);
        dc.setPenWidth(1);
        dessinerFc(dc, palette, fc, x, y, cote, cote);
    }

    // Le libellé d'un chiffre du haut, en petit et en encre douce, à sa ligne de base du gabarit.
    function ecrireLibelle(dc as Dc, palette as Palette, g as Gabarit, x as Number, libelle as String, justification as Number) as Void {
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, x, dc.getHeight() * g.hautLibelle / 100, Graphics.FONT_XTINY, libelle, justification);
    }

    // Le chiffre secondaire en haut à gauche, sous son libellé.
    function dessinerHaut(dc as Dc, palette as Palette, g as Gabarit, libelle as String, valeur as String) as Void {
        var x = dc.getWidth() * g.hautX / 100;
        ecrireLibelle(dc, palette, g, x, libelle, Graphics.TEXT_JUSTIFY_LEFT);
        palette.prendreEncre(dc);
        ecrireMixte(dc, x, dc.getHeight() * g.hautValeur / 100, palette.moyens, palette.lettresMoyennes(dc), decouperChiffres(valeur), Graphics.TEXT_JUSTIFY_LEFT);
    }

    // Le chiffre principal au centre, avec son unité à sa droite ; le tiret long d'une valeur absente, seul, au centre.
    function dessinerCentre(dc as Dc, palette as Palette, g as Gabarit, valeur as String, unite as String) as Void {
        var w = dc.getWidth();
        var base = dc.getHeight() * g.centreBase / 100;
        palette.prendreEncre(dc);
        if (valeur.equals(MANQUANT)) {
            ecrireSurLigne(dc, w / 2, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_CENTER);
            return;
        }
        var x = w * g.centreX / 100;
        ecrireSurLigne(dc, x, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_CENTER);
        var gauche = x + dc.getTextWidthInPixels(valeur, palette.grands) / 2 + w * 2 / 100;
        // « km/h », plus long que « nds », prend une police plus petite s'il dépasse le bord du cadran.
        var police = policeUnite(dc, palette, unite);
        var place = w * 96 / 100 - gauche;
        if (dc.getTextWidthInPixels(unite, police) > place) {
            police = policeTexte(dc, unite, place, w);
        }
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, gauche, base, police, unite, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // GPS perdu en session : à la place du chiffre principal, le tiret long d'une valeur absente, et sous lui le mot
    // qui le dit, en encre inversée.
    function dessinerGpsPerdu(dc as Dc, palette as Palette, g as Gabarit) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var base = h * g.centreBase / 100;
        var mot = WatchUi.loadResource(Rez.Strings.GpsPerdu) as String;
        var police = policeTexte(dc, mot, w * 60 / 100, Graphics.getFontAscent(palette.grands) * 40 / 100);
        var hauteurMot = dc.getFontHeight(police);
        // Le tiret des grands chiffres est à mi-hauteur des chiffres : sa ligne de base remonte de la hauteur du mot.
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, w / 2, base - hauteurMot, palette.grands, MANQUANT, Graphics.TEXT_JUSTIFY_CENTER);
        dessinerMotInverse(dc, palette, base - hauteurMot / 2, police, hauteurMot, mot, 6);
    }

    // Un mot en encre inversée, centré sur l'écran en largeur et sur cy en hauteur, dans un rectangle arrondi de la
    // hauteur donnée, plus large que le mot de marge % de l'écran (« GPS perdu », la pause).
    function dessinerMotInverse(dc as Dc, palette as Palette, cy as Number, police as FontType, hauteur as Number, mot as String, marge as Number) as Void {
        var w = dc.getWidth();
        var largeur = dc.getTextWidthInPixels(mot, police) + w * marge / 100;
        palette.prendreEncre(dc);
        dc.fillRoundedRectangle(w / 2 - largeur / 2, cy - hauteur / 2, largeur, hauteur, hauteur / 4);
        dc.setColor(palette.fond, Graphics.COLOR_TRANSPARENT);
        dc.drawText(w / 2, cy, police, mot, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // Le trait sous le chiffre principal.
    function dessinerTrait(dc as Dc, palette as Palette, g as Gabarit) as Void {
        var w = dc.getWidth();
        var y = dc.getHeight() * g.traitY / 100;
        palette.prendreEncre(dc);
        dc.fillRectangle(w * g.traitMarge / 100, y, w - 2 * w * g.traitMarge / 100, 3);
    }

    // Les deux chiffres du bas, en chiffres moyens et lettres du système, séparés d'un écart et centrés ensemble : sur
    // un écran rond, la rangée est plus étroite que l'écran.
    function dessinerBas(dc as Dc, palette as Palette, g as Gabarit, gauche as String, droite as String) as Void {
        var w = dc.getWidth();
        var base = dc.getHeight() * g.basBase / 100;
        var ecart = w * 6 / 100;
        var lettres = palette.lettresMoyennes(dc);
        var morceauxGauche = decouperChiffres(gauche);
        var morceauxDroite = decouperChiffres(droite);
        var largeurGauche = largeurMixte(dc, palette.moyens, lettres, morceauxGauche);
        var debut = w / 2 - (largeurGauche + ecart + largeurMixte(dc, palette.moyens, lettres, morceauxDroite)) / 2;
        palette.prendreEncre(dc);
        ecrireMixte(dc, debut, base, palette.moyens, lettres, morceauxGauche, Graphics.TEXT_JUSTIFY_LEFT);
        ecrireMixte(dc, debut + largeurGauche + ecart, base, palette.moyens, lettres, morceauxDroite, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // Le nom de l'écran, en titre tout en haut, où l'œil arrive d'abord, dans la convention de la sélection de
    // « Sport » (dessinerSelection) : une pastille de la couleur de l'activité, à texte blanc, au milieu du haut. Dessiné en dernier : rien ne
    // le recouvre.
    function dessinerNom(dc as Dc, couleur as Number, g as Gabarit, nom as String) as Void {
        if (nom.length() == 0) {
            return;
        }
        var w = dc.getWidth();
        var h = dc.getHeight();
        var police = policeTexte(dc, nom, w * 36 / 100, h * g.nomHauteur / 100);
        var cy = h * g.nomY / 100;
        dessinerSelection(dc, couleur, w / 2, cy, dc.getTextWidthInPixels(nom, police) + w * 6 / 100, dc.getFontHeight(police));
        dc.drawText(w / 2, cy, police, nom, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // Le bandeau de la pause, à la place du chiffre principal : le mot en encre inversée, et le bouton qui ouvre le
    // menu (enregistrer, supprimer). Un message bref (enregistrement refusé) prend la place du mot le temps qu'il dure.
    function dessinerPause(dc as Dc, palette as Palette, g as Gabarit, message as String or Null) as Void {
        var mot = message != null ? message : WatchUi.loadResource(Rez.Strings.EnPause) as String;
        dessinerBandeau(dc, palette, g, mot, WatchUi.loadResource(Rez.Strings.AideMenu) as String);
    }

    // La pause demandée, l'enregistrement en cours : le mot en question, et le bouton qui la confirme.
    function dessinerPauseDemandee(dc as Dc, palette as Palette, g as Gabarit) as Void {
        dessinerBandeau(dc, palette, g, WatchUi.loadResource(Rez.Strings.PauseDemandee) as String, WatchUi.loadResource(Rez.Strings.AideConfirmer) as String);
    }

    // La montre n'enregistre pas une session en cours (Surveillance) : le mot du signe de « Timer », et le bouton qui la
    // relance ; sans lui pendant un timer, où ce bouton ouvre l'écran de choix.
    function dessinerNonEnregistre(dc as Dc, palette as Palette, g as Gabarit, avecTimer as Boolean) as Void {
        dessinerBandeau(dc, palette, g, WatchUi.loadResource(Rez.Strings.SigneNon) as String, avecTimer ? "" : WatchUi.loadResource(Rez.Strings.AideRelancer) as String);
    }

    // Le téléphone n'enregistre pas la sortie d'ici, ou plus (:absent), ou attend d'être ouvert pour le faire (:ouvrir) : le
    // temps d'un bandeau (Depart.bandeau), rien n'étant à faire sur la montre, qui enregistre.
    function dessinerTelephone(dc as Dc, palette as Palette, g as Gabarit, quoi as Symbol) as Void {
        dessinerBandeau(dc, palette, g, WatchUi.loadResource(quoi == :ouvrir ? Rez.Strings.OuvrirTelephone : Rez.Strings.TelephoneAbsent) as String, "");
    }

    // Un bandeau à la place du chiffre principal : un mot en encre inversée, et dessous ce que fait un bouton.
    function dessinerBandeau(dc as Dc, palette as Palette, g as Gabarit, mot as String, aide as String) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var hauteurCentre = Graphics.getFontAscent(palette.grands);
        var police = policeTexte(dc, mot, w * 60 / 100, hauteurCentre / 2);
        var hauteur = dc.getFontHeight(police);
        dessinerMotInverse(dc, palette, h * g.centreBase / 100 - hauteurCentre / 2 - hauteur / 6, police, hauteur, mot, 10);
        var policeAide = policeTexte(dc, aide, w * 70 / 100, h * 5 / 100);
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, w / 2, h * g.traitY / 100 - Graphics.getFontDescent(policeAide) - h * 1 / 100, policeAide, aide, Graphics.TEXT_JUSTIFY_CENTER);
    }
}

// Écran « Général » (classe EcranVitesse, nom :vitesse pour le code et l'outil) : la vitesse du moment en très grand,
// en nœuds, ou en km/h à terre (Activite.enNoeuds) ; en haut le max (du dernier bord fini, sinon des 30 dernières secondes : maxAMontrer, Bords.mc) et la
// fréquence cardiaque ; en bas la distance totale et la durée de la session ; l'heure de la montre sous elles. En
// pause, le mot « pause » prend la place de la vitesse, « pause ? » quand elle est demandée ; GPS perdu, la vitesse est absente et le mot « GPS perdu » est
// écrit sous elle.
class EcranVitesse extends EcranDonnees {

    function initialize() {
        EcranDonnees.initialize();
    }

    function nom() as Symbol {
        return :vitesse;
    }

    function nomAffiche() as String {
        return WatchUi.loadResource(Rez.Strings.NomVitesse) as String;
    }

    function dessinerHautGauche(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var max = enregistreur.maxAMontrerMaintenant();
        var libelle = max[0] == :bord ? Rez.Strings.MaxBord : Rez.Strings.Max30s;
        dessinerHaut(dc, palette, g, WatchUi.loadResource(libelle) as String, vitesse(max[1], enregistreur, palette));
    }

    function dessinerMilieu(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var unite = enregistreur.activiteCourante().enNoeuds() ? palette.noeuds : palette.kmh;
        dessinerCentre(dc, palette, g, vitesse(enregistreur.vitesseDuMoment(), enregistreur, palette), unite);
    }

    // Une vitesse en m/s, dite dans l'unité de l'activité choisie, sans l'unité.
    hidden function vitesse(ms as Float or Null, enregistreur as Enregistreur, palette as Palette) as String {
        var sep = palette.separateur;
        return enregistreur.activiteCourante().enNoeuds() ? formaterNoeuds(ms, sep) : formaterKmh(ms, sep);
    }

    // La distance et la durée ; l'heure dessous (dessinerHeure, EcranCouleur.mc).
    function dessinerPied(dc as Dc, enregistreur as Enregistreur, palette as Palette, g as Gabarit) as Void {
        var sep = palette.separateur;
        dessinerBas(dc, palette, g, formaterKm(enregistreur.distanceM(), sep) + " " + palette.km, formaterDuree(enregistreur.dureeMs));
        dessinerHeure(dc, palette, g);
    }
}

// L'heure de la montre, lue à chaque dessin de « Général » (une fois par seconde en session), au format de ses
// réglages (formaterHeure).
function heureDeLaMontre() as String {
    var t = System.getClockTime();
    return formaterHeure(t.hour, t.min, System.getDeviceSettings().is24Hour);
}

// Le texte le plus large que puisse prendre l'heure : une seule police pour toutes les heures.
const HEURE_LA_PLUS_LARGE = "88:88";

// Écran « Prêt », d'avant le départ, après « Sport » et, pour une activité qui la demande à l'ouverture, sa boussole :
// en haut la direction retenue (« vent 240° OSO » ou « vagues 240° OSO », la direction en chiffres moyens), « sans
// vent » ou « sans vagues », rien pour une activité qui ne saisit rien ou dont la direction, saisie au menu seulement,
// est inconnue, et la fréquence cardiaque ; au milieu l'activité choisie sur « Sport », en grand, logo et nom dans une
// pastille de sa couleur ; puis l'état du GPS (recherche, puis prêt), en grand, et en petit les boutons pour
// démarrer et pour revenir à « Sport », chacun omis s'il ne tient pas. Pas de titre : la couleur n'y est que celle
// de l'activité. Une session terminée par le menu : son message seul, le temps que l'application se ferme.
class EcranAvantDepart extends EcranDonnees {

    // Textes fixes, lus une fois ; nom de l'activité de code _nomDe et textes de sa direction (« vent », « sans vent »
    // ou ceux des vagues), relus quand l'activité choisie change.
    hidden var _invitation as String;
    hidden var _retour as String;
    hidden var _libelleDirection as String = "";
    hidden var _sansDirection as String = "";
    hidden var _nom as String = "";
    hidden var _nomDe as Number = -1;
    // La direction retenue en degrés et rose des vents (« 240° OSO »), refaite quand la direction _directionDe change.
    hidden var _direction as String = "";
    hidden var _directionDe as Number or Null = null;

    function initialize() {
        EcranDonnees.initialize();
        _invitation = WatchUi.loadResource(Rez.Strings.AideDemarrer) as String;
        _retour = WatchUi.loadResource(Rez.Strings.AideSport) as String;
    }

    function nom() as Symbol {
        return :avant;
    }

    // « Prêt » n'a pas de titre : son gabarit est celui des écrans sans nom.
    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        var g = palette.gabarit(false);
        var w = dc.getWidth();
        var h = dc.getHeight();
        palette.effacer(dc);
        var message = enregistreur.messageCourant();
        if (enregistreur.fermeture && message != null) {
            // Session terminée, l'application va se fermer : le message seul.
            palette.prendreEncre(dc);
            var policeMessage = policeTexte(dc, message, w * 80 / 100, h * 9 / 100);
            dc.drawText(w / 2, h / 2, policeMessage, message, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }
        dessinerFrequence(dc, palette, g, enregistreur.fcBpm);
        var activite = enregistreur.activiteCourante();
        if (_nomDe != enregistreur.activite) {
            _nom = activite.nomAffiche();
            _libelleDirection = WatchUi.loadResource(activite.texte(TEXTE_LIBELLE)) as String;
            _sansDirection = WatchUi.loadResource(activite.texte(TEXTE_SANS)) as String;
            _nomDe = enregistreur.activite;
        }
        // La direction retenue, ou « sans vent », « sans vagues » après la boussole de l'ouverture ; rien tant qu'une
        // direction saisie au menu seulement est inconnue.
        var direction = enregistreur.directionSaisie();
        if (direction != null || activite.boussoleALOuverture()) {
            dessinerDirectionRetenue(dc, direction, palette, g);
        }
        // À l'entraînement, la séance qui partira avec la session, à la même place.
        var seance = enregistreur.timer.choisie;
        if (seance != null) {
            var x = w * g.hautX / 100;
            var place = w * (g.fcX - g.hautX - 2) / 100;
            ecrireLibelle(dc, palette, g, x, WatchUi.loadResource(Rez.Strings.LibelleSeance) as String, Graphics.TEXT_JUSTIFY_LEFT);
            var policeSeance = policeTexte(dc, seance.nom, place, h * (g.hautValeur - g.hautLibelle - 1) / 100);
            palette.prendreEncre(dc);
            ecrireSurLigne(dc, x, h * g.hautValeur / 100, policeSeance, abregerPourLargeur(dc, seance.nom, policeSeance, place), Graphics.TEXT_JUSTIFY_LEFT);
        }
        // L'activité au milieu, le nom à côté du logo.
        var logo = logoDe(activite, true);
        var largeurNom = w * 62 / 100;
        var policeNom = policeTexte(dc, _nom, largeurNom, h * 12 / 100);
        var hauteur = dc.getFontHeight(policeNom);
        if (logo != null && logo.getHeight() > hauteur) {
            hauteur = logo.getHeight();
        }
        hauteur += h * 3 / 100;
        var cy = h / 2;
        dessinerActivite(dc, activite.couleur, logo, policeNom, largeurNom, cy, hauteur);
        // L'état du GPS, en grand sous l'activité, précédé d'un rond : plein quand il est prêt, vide pendant la recherche.
        var etat = message;
        if (etat == null) {
            etat = WatchUi.loadResource(enregistreur.gpsPret() ? Rez.Strings.GpsPret : Rez.Strings.GpsRecherche) as String;
        }
        var police = policeTexte(dc, etat, w * 70 / 100, h * 11 / 100);
        var baseEtat = cy + hauteur / 2 + h * 3 / 100 + Graphics.getFontAscent(police);
        var r = h * 2 / 100 + 1;
        var largeurEtat = dc.getTextWidthInPixels(etat, police);
        var gaucheEtat = w / 2 - (largeurEtat + 3 * r) / 2;
        var yRond = baseEtat - Graphics.getFontAscent(police) * 35 / 100;
        palette.prendreEncre(dc);
        if (enregistreur.gpsPret()) {
            dc.fillCircle(gaucheEtat + r, yRond, r);
        } else {
            dc.drawCircle(gaucheEtat + r, yRond, r);
        }
        ecrireSurLigne(dc, gaucheEtat + 3 * r, baseEtat, police, etat, Graphics.TEXT_JUSTIFY_LEFT);
        // Les deux boutons de cet écran, en petit, dans la même police : démarrer, puis le retour à « Sport », plus bas ;
        // chacun omis s'il ne tient pas dans la largeur de l'écran à sa ligne de base.
        var policeAide = policeTexte(dc, _invitation, w * 62 / 100, h * 5 / 100);
        var pasAide = Graphics.getFontAscent(policeAide) + h * 2 / 100;
        var baseAide = baseEtat + pasAide + h * 1 / 100;
        palette.prendreEncreDouce(dc);
        ecrireSiTient(dc, policeAide, baseAide, _invitation);
        ecrireSiTient(dc, policeAide, baseAide + pasAide, _retour);
    }

    // Un texte centré sur l'écran à la ligne de base y, s'il tient dans la corde du cadran rond avec une marge ; rien sous
    // le bas de l'écran.
    hidden function ecrireSiTient(dc as Dc, police as FontType, y as Number, texte as String) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        if (y >= h) {
            return;
        }
        var dy = y - h / 2;
        var largeur = (Math.sqrt(w * w / 4 - dy * dy) * 2 * 85 / 100).toNumber();
        if (dc.getTextWidthInPixels(texte, police) <= largeur) {
            ecrireSurLigne(dc, w / 2, y, police, texte, Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    // En haut à gauche, comme le chiffre secondaire des écrans de données : « vent » ou « vagues » et la direction en rose
    // des vents, en chiffres moyens s'ils tiennent avant le rond de la fréquence cardiaque, ou « sans vent », « sans
    // vagues » (direction null).
    hidden function dessinerDirectionRetenue(dc as Dc, direction as Number or Null, palette as Palette, g as Gabarit) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var x = w * g.hautX / 100;
        var largeur = w * (g.fcX - g.hautX - 2) / 100;
        var hauteur = h * (g.hautValeur - g.hautLibelle - 1) / 100;
        palette.prendreEncre(dc);
        var texte = _direction;
        var libelle = _libelleDirection;
        if (direction == null) {
            // Trop large même dans la plus petite police : le premier mot à la place du libellé, le reste en grand.
            var mots = couperSiTropLarge(dc, _sansDirection, POLICES_TEXTE[POLICES_TEXTE.size() - 1], largeur);
            if (mots == null) {
                ecrireEnGrand(dc, palette, x, h * g.hautValeur / 100, _sansDirection, largeur, hauteur, Graphics.TEXT_JUSTIFY_LEFT);
                return;
            }
            texte = mots[1];
            libelle = mots[0];
        } else if (direction != _directionDe) {
            texte = texteVent(direction);
            _direction = texte;
            _directionDe = direction;
        }
        ecrireEnGrand(dc, palette, x, h * g.hautValeur / 100, texte, largeur, hauteur, Graphics.TEXT_JUSTIFY_LEFT);
        ecrireLibelle(dc, palette, g, x, libelle, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // L'activité, centrée en cy : logo et nom, dans une pastille de sa couleur, à la mesure du contenu, de la hauteur
    // donnée ; le nom abrégé s'il dépasse largeurNom.
    hidden function dessinerActivite(dc as Dc, couleur as Number, logo as BitmapResource or Null, police as FontType, largeurNom as Number, cy as Number, hauteur as Number) as Void {
        var w = dc.getWidth();
        var ecartLogo = w * 2 / 100;
        var nom = abregerPourLargeur(dc, _nom, police, largeurNom);
        var largeurContenu = placeDuLogo(logo, ecartLogo) + dc.getTextWidthInPixels(nom, police);
        dessinerSelection(dc, couleur, w / 2, cy, largeurPastille(largeurContenu, w), hauteur);
        var debut = dessinerLogo(dc, logo, w / 2 - largeurContenu / 2, cy, ecartLogo);
        dc.drawText(debut, cy, police, nom, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}
