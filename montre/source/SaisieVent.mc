import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// La saisie de la direction de l'activité, d'où viennent le vent ou les vagues selon ce qu'elle saisit (table des
// activités), aux boutons seulement, ouverte par la ligne « Vent » ou « Vagues » du menu de l'application
// (TrackerBoutons.mc) ou à l'ouverture, après « Sport » : elle ne touche pas à la session, qui continue d'enregistrer
// dessous ; les boutons de la session (pause, fin) n'y agissent pas.

// Rouge du nord de la boussole.
const ROUGE_NORD = 0xFF3030;
// Demi-angles des triangles de la boussole, vus du centre, en degrés entiers par défaut : l'aiguille du nord, une
// demi-base de 0,11 rayon à 0,05 rayon du centre (atan(0,11 / 0,05), 65,56°) ; la tête de la flèche, une demi-base de
// 0,16 rayon à 0,60 rayon (atan(0,16 / 0,60), 14,93°). Ils ne dépendent pas de la taille de l'écran.
const DEMI_ANGLE_AIGUILLE_NORD_DEG = 65;
const DEMI_ANGLE_TETE_FLECHE_DEG = 14;
// Largeur, en % de l'écran, au-delà de laquelle le libellé du bouton du bas à droite passe sur deux lignes : la place
// laissée à droite du cadran de la boussole, où « sans vent » tient (23 % sur la fēnix 7, 24 % sur l'Instinct 3 AMOLED)
// et où « sans vagues » (29 et 31 %) recouvrirait le cercle.
const LIBELLE_BAS_MAX_PC = 26;
// Écart du cap lu au cap dessiné qui fait redessiner la boussole, en degrés : en deçà, aiguille et flèche ne bougent
// pas d'un pixel qui se voie.
const CAP_REDESSIN_DEG = 1.0f;

// Vrai quand le cap lu s'écarte du cap dessiné d'au moins CAP_REDESSIN_DEG, à travers 360° compris, ou que la boussole
// de la montre apparaît ou disparaît (null).
function capChange(dessine as Float or Null, lu as Float or Null) as Boolean {
    if (dessine == null || lu == null) {
        return (dessine == null) != (lu == null);
    }
    return ecartDegres(lu, dessine).abs() >= CAP_REDESSIN_DEG;
}

// Une direction, en degrés et en rose des vents de la langue (« 240° OSO ») ; MANQUANT si elle manque.
function texteVent(degres as Number or Null) as String {
    if (degres == null) {
        return MANQUANT;
    }
    return formaterDegres(degres, true) + " " + roseDesVents(degres, WatchUi.loadResource(Rez.Strings.RoseDesVents) as String);
}

// La saisie de la direction de l'activité choisie, pré-remplie avec la direction connue, sinon la dernière validée pour
// cette sorte de saisie (mémoire de l'application), sinon le nord. Au menu (ouverture faux) : « orientation VENT » ou
// « orientation VAGUE » en titre, seul, le bas droit annule, « OK » referme la saisie. À l'ouverture, après « Sport » :
// en haut le logo et le nom de l'activité, la direction saisie dessous ; « OK » retient la direction, le bas droit
// (« sans vent », « sans vagues ») la laisse inconnue, et l'un comme l'autre mènent à « Prêt ».
function nouvelleSaisie(enregistreur as Enregistreur, palette as Palette, ouverture as Boolean) as [SaisieDirectionVue, SaisieVentBoutons] {
    var activite = enregistreur.activiteCourante();
    var depart = enregistreur.directionSaisie();
    if (depart == null) {
        depart = enregistreur.derniereDirection();
    }
    // Ce qui se saisit : « orientation VENT ».
    var direction = WatchUi.loadResource(activite.texte(TEXTE_PRECISION)) as String;
    var vue = new SaisieDirectionVue(
        ouverture ? WatchUi.loadResource(activite.nom) as String : direction,
        ouverture ? activite : null,
        ouverture ? direction : "",
        WatchUi.loadResource(ouverture ? activite.texte(TEXTE_SANS) : Rez.Strings.Annuler) as String,
        depart != null ? depart : 0,
        palette
    );
    return [vue, new SaisieVentBoutons(enregistreur, vue, ouverture)];
}

// Ouvre la saisie du menu par-dessus la vue montrée (le bas droit en session, la démonstration) ; « OK » et « annuler »
// la referment sur cette vue. Rend la vue et ses boutons.
function ouvrirSaisieVent(enregistreur as Enregistreur, palette as Palette) as [SaisieDirectionVue, SaisieVentBoutons] {
    var saisie = nouvelleSaisie(enregistreur, palette, false);
    WatchUi.pushView(saisie[0], saisie[1], WatchUi.SLIDE_LEFT);
    return saisie;
}

// La saisie d'une direction d'où vient quelque chose (le vent, les vagues) : une boussole vivante, la montre
// tenue à plat. Le nord réel, d'après la boussole de la montre (capBoussole), en aiguille rouge avec la lettre « N » ;
// une grande flèche qui traverse le cadran dans le sens où souffle le vent, la queue du côté d'où il vient (la
// direction saisie), placée par rapport au nord réel : tourner le poignet fait tourner les deux ensemble, changer la
// direction aux boutons fait tourner la flèche. Sans boussole, le nord reste en haut. La valeur se lit en degrés et en
// rose des vents sous le cadran ; les deux boutons de gauche montent et descendent de PAS_SAISIE_VENT_DEG (triangles à
// gauche), celui du milieu fait défiler la valeur tant qu'il est tenu (pasDeDefilement, cadencé par le même minuteur que
// la boussole ; une flèche qui tourne autour de son triangle le dit), le haut droit valide (« OK »), le bas droit annule.
// La boussole est relue toutes les BOUSSOLE_PERIODE_MS tant que la saisie est à l'écran, plus du tout ensuite ; l'écran
// n'est redessiné que si le cap lu ou la valeur a changé (avancer). Rien du vent n'est écrit en dur ici : titre,
// précision et valeur de départ sont donnés.
class SaisieDirectionVue extends WatchUi.View {

    var degres as Number;
    hidden var _titre as String;
    // L'activité dont le logo précède le titre (boussole de l'ouverture) ; null sans logo.
    hidden var _activite as Activite or Null;
    hidden var _precision as String;
    // Ce que fait le bouton du bas à droite, écrit près de lui : « annuler », ou « sans vent » à l'ouverture.
    hidden var _libelleBas as String;
    hidden var _palette as Palette;
    hidden var _minuteur as Timer.Timer or Null = null;
    // Bouton du milieu à gauche tenu, et début de la tenue, en millisecondes de l'horloge de la montre (System.getTimer).
    hidden var _tenu as Boolean = false;
    hidden var _debutTenueMs as Number = 0;
    // Ce que montre le dernier dessin, cap lu et valeur ; -1 demande le suivant quoi qu'il en soit (affichage).
    hidden var _capDessine as Float or Null;
    hidden var _degresDessines as Number = -1;

    function initialize(titre as String, activite as Activite or Null, precision as String, libelleBas as String, degres as Number, palette as Palette) {
        View.initialize();
        _titre = titre;
        _activite = activite;
        _precision = precision;
        _libelleBas = libelleBas;
        self.degres = normaliserDegres(degres);
        _palette = palette;
    }

    // La saisie à l'écran : la boussole est relue régulièrement.
    function onShow() as Void {
        // Un minuteur resté vivant d'un affichage précédent est arrêté d'abord : la montre en accorde très peu.
        var ancien = _minuteur;
        if (ancien != null) {
            ancien.stop();
        }
        var minuteur = new Timer.Timer();
        minuteur.start(method(:rafraichir), BOUSSOLE_PERIODE_MS, true);
        _minuteur = minuteur;
        _degresDessines = -1;
        // L'application ne la redessine plus : elle le fait d'elle-même.
        var app = Application.getApp() as TrackerApp;
        app.boussoleMontree = true;
    }

    // La saisie quitte l'écran : plus aucune relecture, plus de défilement.
    function onHide() as Void {
        var minuteur = _minuteur;
        if (minuteur != null) {
            minuteur.stop();
        }
        _minuteur = null;
        arreterTenue();
        var app = Application.getApp() as TrackerApp;
        app.boussoleMontree = false;
    }

    // Le bouton du milieu à gauche vient d'être enfoncé : le défilement commencera après DEFILEMENT_DELAI_MS s'il reste
    // tenu.
    function commencerTenue() as Void {
        _tenu = true;
        _debutTenueMs = System.getTimer();
    }

    // Relâché : le défilement s'arrête net.
    function arreterTenue() as Void {
        _tenu = false;
    }

    // À chaque battement de la boussole : la boussole relue, le défilement avancé, le dessin s'il a lieu d'être.
    function rafraichir() as Void {
        if (avancer(System.getTimer(), capBoussole())) {
            WatchUi.requestUpdate();
        }
    }

    // Un battement à l'heure maintenantMs de la montre (System.getTimer), le cap lu étant cap : un pas du défilement,
    // vers le haut, si le bouton du milieu est tenu ; vrai quand l'écran doit être redessiné, la valeur ou le cap ayant
    // changé depuis le dernier dessin (ou la vue venant de s'afficher). Tenu plus de DEFILEMENT_MAX_MS, le relâchement
    // est tenu pour perdu.
    function avancer(maintenantMs as Number, cap as Float or Null) as Boolean {
        if (_tenu) {
            var tenueMs = maintenantMs - _debutTenueMs;
            if (tenueMs > DEFILEMENT_MAX_MS) {
                arreterTenue();
            } else {
                degres = normaliserDegres(degres + pasDeDefilement(tenueMs));
            }
        }
        return degres != _degresDessines || capChange(_capDessine, cap);
    }

    // Ce que montre le dessin qui vient d'être fait : les battements suivants ne redessinent que si cela change.
    function retenirDessin(cap as Float or Null) as Void {
        _capDessine = cap;
        _degresDessines = degres;
    }

    function onUpdate(dc as Dc) as Void {
        var palette = _palette;
        var w = dc.getWidth();
        var h = dc.getHeight();
        palette.effacer(dc);
        // Le cadran, centré.
        var cx = w / 2;
        var cy = h / 2;
        var rayon = w * 26 / 100;
        dessinerTitre(dc, palette);
        var cap = capBoussole();
        dessinerBoussole(dc, palette, cx, cy, rayon, cap, degres);
        // La valeur, sous le cadran, le plus grand possible entre lui et sa ligne de base. La rose des vents est relue au
        // dessin, qui n'a lieu que si la valeur ou le cap a changé : la boussole n'en garde rien entre deux dessins.
        var texte = texteVent(degres);
        var base = h * 90 / 100;
        dc.setColor(palette.encre, Graphics.COLOR_TRANSPARENT);
        ecrireEnGrand(dc, palette, cx, base, texte, w * 60 / 100, base - cy - rayon - h * 1 / 100 - 1, Graphics.TEXT_JUSTIFY_CENTER);
        dessinerAidesSaisie(dc, palette, _libelleBas, true);
        retenirDessin(cap);
    }

    // Titre et précision, le titre le plus grand possible au-dessus de la précision, centrés en haut, où le bord rond
    // resserre l'écran.
    hidden function dessinerTitre(dc as Dc, palette as Palette) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var x = w / 2;
        var largeur = w * 56 / 100;
        var baseTitre = h * 15 / 100;
        var activite = _activite;
        var ecart = w * 2 / 100;
        // Le logo de l'activité, à l'encre de l'écran ; aucun pour la saisie du menu.
        var logo = activite != null ? logoDe(activite, true) : null;
        // Le logo prend sa place dans la largeur accordée : un nom long (« Planche à voile ») ne doit pas pousser le
        // titre sur le bord du cadran. Trop long même dans la plus petite police, il est abrégé.
        var place = largeur - placeDuLogo(logo, ecart);
        var titre = abregerPourLargeur(dc, _titre, POLICES_TEXTE[POLICES_TEXTE.size() - 1], place);
        var policeTitre = policeQuiTient(dc, POLICES_TEXTE, titre, place, h * 10 / 100);
        dc.setColor(palette.encre, Graphics.COLOR_TRANSPARENT);
        if (logo != null) {
            // Le logo devant le nom de l'activité ; le nom et lui centrés ensemble.
            var largeurTitre = dc.getTextWidthInPixels(titre, policeTitre);
            var gauche = x - (placeDuLogo(logo, ecart) + largeurTitre) / 2;
            var debut = dessinerLogo(dc, logo, gauche, baseTitre - Graphics.getFontAscent(policeTitre) * 40 / 100, ecart);
            ecrireSurLigne(dc, debut, baseTitre, policeTitre, titre, Graphics.TEXT_JUSTIFY_LEFT);
        } else {
            ecrireSurLigne(dc, x, baseTitre, policeTitre, titre, Graphics.TEXT_JUSTIFY_CENTER);
        }
        dc.setColor(palette.encreDouce, Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, x, h * 22 / 100, policeQuiTient(dc, POLICES_TEXTE, _precision, largeur, h * 5 / 100), _precision, Graphics.TEXT_JUSTIFY_CENTER);
    }
}

// La boussole de la saisie, de centre (cx, cy) et de rayon donnés : un cercle, le nord réel (aiguille et « N ») d'après
// le cap de la montre (null : nord en haut), et la flèche de la direction saisie, queue du côté d'où elle vient.
function dessinerBoussole(dc as Dc, palette as Palette, cx as Number, cy as Number, rayon as Number, capMontre as Float or Null, directionDeg as Number) as Void {
    var r = rayon.toFloat();
    dc.setColor(palette.encreDouce, Graphics.COLOR_TRANSPARENT);
    dc.setPenWidth(2);
    dc.drawCircle(cx, cy, rayon);
    // Le nord : une aiguille du centre vers le nord, et la lettre au-delà de sa pointe, dans le cercle.
    var nord = angleSurEcran(0.0f, capMontre);
    var aiguille = triangleAuCap(cx, cy, r * 0.62f, r * 0.12f, nord, DEMI_ANGLE_AIGUILLE_NORD_DEG);
    var lettre = pointAuCap(cx, cy, r * 0.80f, nord);
    var policeN = policeQuiTient(dc, POLICES_TEXTE, "N", rayon, rayon * 30 / 100);
    dc.setColor(ROUGE_NORD, Graphics.COLOR_TRANSPARENT);
    dc.fillPolygon(aiguille);
    dc.drawText(lettre[0], lettre[1], policeN, "N", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    // La direction saisie : un fût de la queue à la pointe, à travers le centre, une tête à la pointe, un rond à la queue.
    var fleche = flecheDeDirection(directionDeg, capMontre);
    var queue = pointAuCap(cx, cy, r * 0.92f, fleche[0]);
    var base = pointAuCap(cx, cy, r * 0.60f, fleche[1]);
    dc.setColor(palette.encre, Graphics.COLOR_TRANSPARENT);
    dc.setPenWidth(rayon / 14 + 1);
    dc.drawLine(queue[0], queue[1], base[0], base[1]);
    dc.setPenWidth(1);
    dc.fillPolygon(triangleAuCap(cx, cy, r * 0.96f, r * 0.62f, fleche[1], DEMI_ANGLE_TETE_FLECHE_DEG));
    dc.fillCircle(queue[0], queue[1], rayon / 12 + 1);
}

// Ce que font les boutons pendant la saisie : triangles vers le haut et vers le bas près des deux boutons de gauche,
// « OK » près du bouton du haut à droite, et ce que fait celui du bas à droite près de lui (annuler). tenir : le triangle
// du haut s'entoure d'une flèche qui tourne, le bouton du milieu faisant défiler la valeur tant qu'il est tenu (la
// boussole ; pas « Sport »).
function dessinerAidesSaisie(dc as Dc, palette as Palette, annuler as String, tenir as Boolean) as Void {
    var w = dc.getWidth();
    var h = dc.getHeight();
    var demi = w * 3 / 100 + 1;
    var gauche = w * 5 / 100;
    var haut = h * 50 / 100;
    var bas = h * 68 / 100;
    dc.setColor(palette.encreDouce, Graphics.COLOR_TRANSPARENT);
    dc.fillPolygon([[gauche + demi, haut - demi], [gauche + 2 * demi, haut + demi], [gauche, haut + demi]] as Array<Point2D>);
    dc.fillPolygon([[gauche, bas - demi], [gauche + 2 * demi, bas - demi], [gauche + demi, bas + demi]] as Array<Point2D>);
    if (tenir) {
        // Un cercle autour du triangle, ouvert à droite, de 45° (en haut à droite) à 345° dans le sens inverse des
        // aiguilles d'une montre ; à son bout du haut, une pointe à angle droit tournée vers l'ouverture, dans le sens
        // des aiguilles d'une montre. Le rayon laisse le triangle et le bord de l'écran libres.
        var cx = gauche + demi;
        var r = 2 * demi - 1;
        dc.setPenWidth(w / 120);
        dc.drawArc(cx, haut, r, Graphics.ARC_COUNTER_CLOCKWISE, 45, 345);
        // Le bout de l'arc, à 45° : cosinus et sinus pris à 0,7.
        var x = cx + r * 7 / 10;
        var y = haut - r * 7 / 10;
        var p = demi / 2;
        dc.fillPolygon([[x + p, y - p], [x - p, y + p], [x + p, y + p]] as Array<Point2D>);
    }
    var police = policeQuiTient(dc, POLICES_TEXTE, annuler, w * 24 / 100, h * 5 / 100);
    ecrireSurLigne(dc, w * 91 / 100, h * 34 / 100, police, palette.valider, Graphics.TEXT_JUSTIFY_RIGHT);
    var x = w * 90 / 100;
    var y = h * 75 / 100;
    // Trop large pour la place à droite du cadran (« sans vagues »), il passe sur deux lignes, coupé à son premier
    // espace, la première au-dessus.
    var mots = couperSiTropLarge(dc, annuler, police, w * LIBELLE_BAS_MAX_PC / 100);
    if (mots != null) {
        ecrireSurLigne(dc, x, y - dc.getFontHeight(police), police, mots[0], Graphics.TEXT_JUSTIFY_RIGHT);
        annuler = mots[1];
    }
    ecrireSurLigne(dc, x, y, police, annuler, Graphics.TEXT_JUSTIFY_RIGHT);
}

// Les boutons de la saisie du vent ; le toucher est ignoré. Les deux boutons de gauche passent par l'enfoncement
// (onKeyPressed) : un pas dès l'enfoncement. Celui du milieu fait ensuite défiler la valeur tant qu'il est tenu
// (SaisieDirectionVue.rafraichir), jusqu'à son relâchement (onKeyReleased) ; celui du bas ne fait qu'un pas, la montre
// prenant pour elle le bouton du bas à gauche tenu (elle change d'écran). Une montre qui n'enverrait pas l'enfoncement
// garde l'appui court (onKey). Tenir le bouton du milieu à gauche est aussi le geste « menu » de la montre : il arrive
// en KEY_MENU, que la saisie avale (ni menu, ni fermeture, ni second pas), comme toute autre touche hors de la lumière.
class SaisieVentBoutons extends BoutonsSansToucher {

    hidden var _vue as SaisieDirectionVue;
    // Vrai dès qu'un enfoncement de bouton a été reçu : les pas viennent alors de lui, onKey ne les compte plus.
    hidden var _enfoncementsRecus as Boolean = false;
    // Vrai pour la boussole de l'ouverture : « OK » et le bas droit (« sans vent », « sans vagues ») mènent à « Prêt » au
    // lieu de refermer la saisie.
    hidden var _ouverture as Boolean;

    function initialize(enregistreur as Enregistreur, vue as SaisieDirectionVue, ouverture as Boolean) {
        BoutonsSansToucher.initialize(enregistreur);
        _vue = vue;
        _ouverture = ouverture;
    }

    // « OK » (aussi appelé par la démonstration) : la direction est retenue.
    function valider() as Void {
        if (_ouverture) {
            _enregistreur.ouverture.valider(_enregistreur, _vue.degres);
            montrerPhase();
            return;
        }
        _enregistreur.saisirDirection(_vue.degres);
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }

    // Le bouton du bas à droite (aussi appelé par la démonstration) : à l'ouverture, « sans vent » ou « sans vagues » ;
    // sinon, annuler.
    function renoncer() as Void {
        if (_ouverture) {
            _enregistreur.ouverture.sansDirection(_enregistreur);
            montrerPhase();
            return;
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }

    // Sens d'un bouton de gauche : 1 pour le milieu (monter), -1 pour le bas (descendre), 0 pour un autre.
    hidden function sensDe(touche as Number) as Number {
        if (touche == WatchUi.KEY_UP) {
            return 1;
        }
        return touche == WatchUi.KEY_DOWN ? -1 : 0;
    }

    // Un bouton de gauche enfoncé (aussi appelé par la démonstration) : un pas tout de suite ; pour celui du milieu, le
    // défilement ensuite.
    function appuyer(sens as Number) as Void {
        _vue.degres = pasSaisieVent(_vue.degres, sens);
        if (sens > 0) {
            _vue.commencerTenue();
        }
        WatchUi.requestUpdate();
    }

    // Le bouton relâché (aussi appelé par la démonstration).
    function relacher() as Void {
        _vue.arreterTenue();
    }

    function onKeyPressed(evenement as WatchUi.KeyEvent) as Boolean {
        var sens = sensDe(evenement.getKey());
        if (sens == 0) {
            return false;
        }
        _enfoncementsRecus = true;
        appuyer(sens);
        return true;
    }

    // Seul le relâchement du bouton du milieu arrête le défilement : un appui bref sur celui du bas ne le coupe pas.
    function onKeyReleased(evenement as WatchUi.KeyEvent) as Boolean {
        var sens = sensDe(evenement.getKey());
        if (sens > 0) {
            _vue.arreterTenue();
        }
        return sens != 0;
    }

    function onKey(evenement as WatchUi.KeyEvent) as Boolean {
        var touche = evenement.getKey();
        var sens = sensDe(touche);
        if (sens != 0) {
            if (!_enfoncementsRecus) {
                _vue.degres = pasSaisieVent(_vue.degres, sens);
            }
        } else if (touche == WatchUi.KEY_ENTER || touche == WatchUi.KEY_START) {
            valider();
        } else if (touche == WatchUi.KEY_ESC) {
            renoncer();
        } else {
            // La lumière reste à la montre ; le reste, dont le geste « menu » d'un bouton tenu, est avalé ici.
            return touche != WatchUi.KEY_LIGHT;
        }
        WatchUi.requestUpdate();
        return true;
    }
}
