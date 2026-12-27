import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// L'écran « Sport », le premier de l'application : la liste des choix de la phase (Ouverture.choix : les cinq familles,
// ou les activités reçues du téléphone pour l'une d'elles, « Timer » à la fin de celle d'Entraînement) qui défile sous une sélection fixe, au milieu. Trois lignes
// visibles, chacune avec son nom, précédé de son logo (logoDe, EcranCouleur.mc) : le choix en cours au milieu, en grand,
// dans la pastille de sa couleur, texte et logo blancs (dessinerSelection, comme sur « Prêt ») ; le précédent au-dessus et le
// suivant au-dessous, plus petits, à l'encre de l'écran ; la liste tourne en boucle. Un titre (« Sport », ou le nom de la
// famille) et un repère de position (« 4/5 ») ; les aides de la boussole (dessinerAidesSaisie) : deux triangles à gauche,
// « OK » près du haut droit, « quitter » (ou « retour » vers les familles) près du bas droit. Tout se place en fractions
// de l'écran.
//
// Rien n'est rechargé à chaque dessin : textes fixes lus une fois, et les trois lignes visibles (nom, police, logo)
// préparées seulement quand la sélection change (preparer).
class SportVue extends WatchUi.View {

    hidden var _enregistreur as Enregistreur;
    hidden var _palette as Palette;
    // Les codes de la liste ; l'écran est refait à chaque phase, pour la famille choisie alors.
    hidden var _choix as Array<Number>;
    hidden var _phase as Symbol;
    hidden var _famille as Number;
    hidden var _titre as String;
    // Ce que fait le bouton du bas à droite.
    hidden var _basDroit as String;
    // Code du choix au milieu pour lequel les lignes sont prêtes ; -1 avant le premier dessin.
    hidden var _centre as Number = -1;
    // Les trois lignes visibles, de haut en bas (précédente, choisie, suivante) : texte (null : ligne absente, avec moins
    // de trois choix), police, logo (null sans logos), largeur du logo et du texte ensemble, centre vertical.
    hidden var _textes as Array<String or Null> = [null, null, null] as Array<String or Null>;
    hidden var _polices as Array<FontType> = [Graphics.FONT_XTINY, Graphics.FONT_XTINY, Graphics.FONT_XTINY] as Array<FontType>;
    hidden var _logos as Array<BitmapResource or Null> = [null, null, null] as Array<BitmapResource or Null>;
    hidden var _largeurs as Array<Number> = [0, 0, 0] as Array<Number>;
    hidden var _ys as Array<Number> = [0, 0, 0] as Array<Number>;
    // Centre horizontal des lignes, taille de la sélection, police du titre, repère de position.
    hidden var _cx as Number = 0;
    hidden var _largeurSelection as Number = 0;
    hidden var _hauteurSelection as Number = 0;
    hidden var _policeTitre as FontType = Graphics.FONT_XTINY;
    hidden var _baseTitre as Number = 0;
    hidden var _repere as String = "";
    // Couleur de l'activité choisie.
    hidden var _couleur as Number = 0;

    function initialize(enregistreur as Enregistreur, palette as Palette) {
        View.initialize();
        _enregistreur = enregistreur;
        _palette = palette;
        var ouverture = enregistreur.ouverture;
        var familles = ouverture.phase == :famille;
        _phase = ouverture.phase;
        _famille = familleDeCode(enregistreur.activite);
        _choix = ouverture.choix(enregistreur);
        _titre = familles ? WatchUi.loadResource(Rez.Strings.TitreSport) as String : activiteDeCode(familleDeCode(enregistreur.activite)).nomAffiche();
        _basDroit = WatchUi.loadResource(familles ? Rez.Strings.Quitter : Rez.Strings.RetourFamilles) as String;
    }

    function onUpdate(dc as Dc) as Void {
        var palette = _palette;
        var w = dc.getWidth();
        var h = dc.getHeight();
        // Le choix en cours peut avoir quitté cette liste : la montre redessine l'écran d'avant pendant le glissement vers
        // le suivant. Elle garde alors ses lignes, sans planter.
        var ouverture = _enregistreur.ouverture;
        if (ouverture.phase == _phase) {
            // La ligne « Timer » paraît ou s'en va sous les yeux, avec la liste du téléphone.
            var choix = ouverture.choix(_enregistreur);
            if (choix.size() != _choix.size() && familleDeCode(_enregistreur.activite) == _famille) {
                _choix = choix;
                _centre = -1;
            }
            var choisi = ouverture.choisi(_enregistreur);
            if (choisi != _centre && _choix.indexOf(choisi) >= 0) {
                preparer(dc, choisi);
            }
        }
        palette.effacer(dc);
        // Le titre au-dessus de la liste (preparer) ; le repère sous la liste.
        palette.prendreEncre(dc);
        ecrireSurLigne(dc, w / 2, _baseTitre, _policeTitre, _titre, Graphics.TEXT_JUSTIFY_CENTER);
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, w / 2, h * 88 / 100, Graphics.FONT_XTINY, _repere, Graphics.TEXT_JUSTIFY_CENTER);
        dessinerAidesSaisie(dc, palette, _basDroit, false);
        var ecart = w * 2 / 100;
        for (var k = 0; k < 3; k++) {
            var texte = _textes[k];
            if (texte == null) {
                continue;
            }
            var cy = _ys[k];
            if (k == 1) {
                dessinerSelection(dc, _couleur, _cx, cy, _largeurSelection, _hauteurSelection);
            } else {
                palette.prendreEncre(dc);
            }
            var debut = dessinerLogo(dc, _logos[k], _cx - _largeurs[k] / 2, cy, ecart);
            dc.drawText(debut, cy, _polices[k], texte, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }

    // Les trois lignes autour du choix en cours (son code) : noms et logos de ces seuls choix, la plus grande police du
    // système où chaque nom tient avec son logo (au milieu jusqu'à la plus grande, autour au plus d'un cran sous celle du
    // milieu), un nom trop long même dans la plus petite abrégé ; places et taille de la sélection.
    hidden function preparer(dc as Dc, code as Number) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var nombre = _choix.size();
        var choisie = _choix.indexOf(code);
        // Places, en fractions de l'écran, et hauteurs au plus des lettres (au-dessus de la ligne de base) : la sélection
        // au milieu de l'écran, entre les triangles, les voisines assez étroites pour laisser « OK » et « quitter ».
        _cx = w / 2;
        var largeurCentre = w * 74 / 100;
        var largeurCote = w * 52 / 100;
        var hauteurCentre = h * 12 / 100;
        var hauteurCote = h * 7 / 100;
        _repere = (choisie + 1).toString() + "/" + nombre;
        var marge = w * 3 / 100;
        var ecart = w * 2 / 100;
        var indices = [rangVoisin(choisie, -1, nombre), choisie, rangVoisin(choisie, 1, nombre)] as Array<Number>;
        var rangCentre = 0;
        for (var k = 1; k < 4; k++) {
            // Le milieu d'abord : la police des voisines en dépend.
            var j = k % 3;
            var i = indices[j];
            // Moins de trois choix : pas de ligne en double, ni de ligne qui répète la choisie.
            if (j != 1 && (i == choisie || (j == 0 && i == indices[2]))) {
                _textes[j] = null;
                continue;
            }
            var activite = activiteDeCode(_choix[i]);
            var logo = logoDe(activite, true);
            var nom = activite.nomAffiche();
            if (j == 1) {
                _couleur = activite.couleur;
            }
            var place = (j == 1 ? largeurCentre - 2 * marge : largeurCote) - placeDuLogo(logo, ecart);
            var polices = j == 1 ? POLICES_TEXTE : POLICES_TEXTE.slice(rangCentre + 1 < POLICES_TEXTE.size() ? rangCentre + 1 : rangCentre, null);
            var police = policeQuiTient(dc, polices, nom, place, j == 1 ? hauteurCentre : hauteurCote);
            if (j == 1) {
                rangCentre = POLICES_TEXTE.indexOf(police);
            }
            var texte = abregerPourLargeur(dc, nom, police, place);
            _textes[j] = texte;
            _polices[j] = police;
            _logos[j] = logo;
            _largeurs[j] = placeDuLogo(logo, ecart) + dc.getTextWidthInPixels(texte, police);
        }
        // Hauteurs des lignes : celle de la plus grande police permise, la même pour tous les choix ; la sélection
        // un peu plus haute que ses lettres. Les logos ont tous la même taille.
        var logoChoisi = _logos[1];
        var logoHauteur = logoChoisi != null ? logoChoisi.getHeight() : 0;
        var hauteurLigne = dc.getFontHeight(policeTexte(dc, "", w, hauteurCote));
        if (hauteurLigne < logoHauteur) {
            hauteurLigne = logoHauteur;
        }
        _hauteurSelection = dc.getFontHeight(policeTexte(dc, "", w, hauteurCentre));
        if (_hauteurSelection < logoHauteur) {
            _hauteurSelection = logoHauteur;
        }
        _hauteurSelection += h * 3 / 100;
        var pas = _hauteurSelection / 2 + h * 1 / 100 + hauteurLigne / 2;
        var milieu = h / 2;
        _ys = [milieu - pas, milieu, milieu + pas] as Array<Number>;
        // Le titre : la plus grande police du système qui tient, jambages compris (comptés à ceux de la plus grande),
        // entre son haut permis et la première ligne de la liste ; centré, au plus d'une demi-largeur, sous 9 % de la
        // hauteur, où le cercle est plus large que lui. Calé d'abord juste au-dessus de la liste, il remonte ensuite de la
        // moitié de la place libre au-dessus de lui, jamais au-dessus de son haut permis, ni plus bas que calé.
        var dessus = _ys[0] - hauteurLigne / 2 - h * 2 / 100;
        var hautPermis = h * 9 / 100;
        _policeTitre = policeTexte(dc, _titre, w / 2, dessus - Graphics.getFontDescent(Graphics.FONT_LARGE) - hautPermis);
        var hautLettres = Graphics.getFontAscent(_policeTitre);
        var haut = dessus - Graphics.getFontDescent(_policeTitre) - hautLettres;
        var remonte = haut / 2 > hautPermis ? haut / 2 : hautPermis;
        _baseTitre = (remonte < haut ? remonte : haut) + hautLettres;
        // La sélection : une pastille à la mesure du nom, au plus la place du milieu.
        var pastille = largeurPastille(_largeurs[1], w);
        _largeurSelection = pastille < largeurCentre ? pastille : largeurCentre;
        _centre = code;
    }
}

// Les boutons de « Sport » ; le toucher est ignoré. Milieu à gauche : le choix précédent (la mise en évidence monte),
// bas à gauche : le suivant (elle descend), en boucle ; haut droit : la suite pour le choix en cours (Ouverture.
// validerSport) ; bas droit : des activités d'une famille, retour aux familles ; des familles, quitter l'application (la
// montre la ferme, « Sport » étant seul dans la pile). Le geste « menu » (milieu à gauche tenu) et toute autre touche
// hors de la lumière sont avalés.
class SportBoutons extends BoutonsSansToucher {

    function initialize(enregistreur as Enregistreur) {
        BoutonsSansToucher.initialize(enregistreur);
    }

    // Un bouton de gauche (aussi appelé par la démonstration) : sens -1 le choix précédent, 1 le suivant.
    function changer(sens as Number) as Void {
        _enregistreur.ouverture.changerSport(_enregistreur, sens);
        WatchUi.requestUpdate();
    }

    // « OK » (aussi appelé par la démonstration) : le choix est fait, l'écran suivant s'ouvre ; sur la ligne « Timer », la
    // liste des timers, dont le retour ramène ici.
    function valider() as Void {
        if (_enregistreur.ouverture.surTimer()) {
            ouvrirMenuDesTimers(_enregistreur);
            return;
        }
        _enregistreur.ouverture.validerSport(_enregistreur);
        montrerPhase();
    }

    function onKey(evenement as WatchUi.KeyEvent) as Boolean {
        var touche = evenement.getKey();
        if (touche == WatchUi.KEY_UP) {
            changer(-1);
        } else if (touche == WatchUi.KEY_DOWN) {
            changer(1);
        } else if (touche == WatchUi.KEY_ENTER || touche == WatchUi.KEY_START) {
            valider();
        } else if (touche == WatchUi.KEY_ESC && _enregistreur.ouverture.revenirAuxFamilles(_enregistreur)) {
            montrerPhase();
        } else {
            // Des familles, le bas droit (retour) quitte l'application ; la lumière reste à la montre ; le reste est
            // avalé.
            return touche != WatchUi.KEY_ESC && touche != WatchUi.KEY_LIGHT;
        }
        return true;
    }
}
