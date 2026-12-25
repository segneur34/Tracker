import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.WatchUi;

// Polices de texte du système, de la plus grande à la plus petite.
const POLICES_TEXTE = [
    Graphics.FONT_LARGE,
    Graphics.FONT_MEDIUM,
    Graphics.FONT_SMALL,
    Graphics.FONT_TINY,
    Graphics.FONT_XTINY
] as Array<FontType>;

// Les couleurs des écrans, les polices de chiffres de la taille d'écran de la montre, et les mots lus une fois dans les
// ressources (langue de la montre).
//
// Toutes les montres visées ont un écran rond en couleur : fond noir, chiffres blancs, une seule touche de couleur, celle
// de l'activité (Activite.couleur, la même qu'au téléphone) sous le nom de l'écran ou l'activité choisie ; l'écran
// « Timer » y ajoute celles des phases.
//
// Les chiffres sont ceux d'Inter, dessinés pour chaque famille d'écran (montre/polices.mjs, dossiers de ressources
// qualifiés resources-<forme>-<taille>) : la montre ne charge que ceux de sa taille. Lettres et unités restent en
// police du système.
class Palette {

    var fond as Number = Graphics.COLOR_BLACK;
    var encre as Number = Graphics.COLOR_WHITE;
    // Libellés, plus discrets que les chiffres.
    var encreDouce as Number = Graphics.COLOR_LT_GRAY;

    // Chiffres de la vitesse du moment, et chiffres secondaires (max, distance, durée, fréquence cardiaque).
    var grands as FontType;
    var moyens as FontType;

    var separateur as String;
    var noeuds as String;
    var kmh as String;
    var km as String;
    // « OK », écrit près du bouton du haut à droite sur « Sport » et les boussoles, redessinées plusieurs fois par
    // seconde.
    var valider as String;

    function initialize() {
        grands = WatchUi.loadResource(Rez.Fonts.ChiffresGrands) as FontType;
        moyens = WatchUi.loadResource(Rez.Fonts.ChiffresMoyens) as FontType;
        separateur = WatchUi.loadResource(Rez.Strings.SeparateurDecimal) as String;
        noeuds = WatchUi.loadResource(Rez.Strings.UniteNoeuds) as String;
        kmh = WatchUi.loadResource(Rez.Strings.UniteKmh) as String;
        km = WatchUi.loadResource(Rez.Strings.UniteKm) as String;
        valider = WatchUi.loadResource(Rez.Strings.Valider) as String;
    }

    // La police du système des lettres accolées aux chiffres moyens (« km », « h », « OSO ») : la plus grande qui reste
    // nettement plus petite qu'eux, pour que les chiffres se lisent d'abord. Cherchée au premier dessin, gardée ensuite.
    hidden var _lettresMoyennes as FontType or Null = null;

    function lettresMoyennes(dc as Dc) as FontType {
        var police = _lettresMoyennes;
        if (police == null) {
            police = policeTexte(dc, "h", dc.getWidth(), Graphics.getFontAscent(moyens) * 80 / 100);
            _lettresMoyennes = police;
        }
        return police;
    }

    // Les deux gabarits des écrans de données (Gabarit), avec et sans titre, faits au premier dessin qui les demande et
    // partagés par les écrans.
    hidden var _gabaritTitre as Gabarit or Null = null;
    hidden var _gabaritSansTitre as Gabarit or Null = null;

    function gabarit(sousLeNom as Boolean) as Gabarit {
        var g = sousLeNom ? _gabaritTitre : _gabaritSansTitre;
        if (g == null) {
            g = new Gabarit(sousLeNom);
            if (sousLeNom) {
                _gabaritTitre = g;
            } else {
                _gabaritSansTitre = g;
            }
        }
        return g;
    }

    // Prend l'encre des chiffres, ou l'encre douce des libellés, sur fond transparent.
    function prendreEncre(dc as Dc) as Void {
        dc.setColor(encre, Graphics.COLOR_TRANSPARENT);
    }

    function prendreEncreDouce(dc as Dc) as Void {
        dc.setColor(encreDouce, Graphics.COLOR_TRANSPARENT);
    }

    // Efface l'écran à la couleur du fond et prend l'encre.
    function effacer(dc as Dc) as Void {
        dc.setColor(encre, fond);
        dc.clear();
        dc.setAntiAlias(true);
    }
}

// La plus grande police de la liste où le texte tient dans largeur × hauteur (hauteur au-dessus de la ligne de
// base) ; la dernière sinon.
function policeQuiTient(dc as Dc, polices as Array<FontType>, texte as String, largeur as Number, hauteur as Number) as FontType {
    for (var i = 0; i < polices.size(); i++) {
        var police = polices[i];
        if (dc.getTextWidthInPixels(texte, police) <= largeur && Graphics.getFontAscent(police) <= hauteur) {
            return police;
        }
    }
    return polices[polices.size() - 1];
}

// policeQuiTient parmi toutes les polices de texte du système (POLICES_TEXTE).
function policeTexte(dc as Dc, texte as String, largeur as Number, hauteur as Number) as FontType {
    return policeQuiTient(dc, POLICES_TEXTE, texte, largeur, hauteur);
}

// Un texte de plusieurs mots (« sans vagues ») plus large que largeur dans cette police, coupé à son premier espace :
// [premier mot, reste] ; null s'il tient ou n'a pas d'espace.
function couperSiTropLarge(dc as Dc, texte as String, police as FontType, largeur as Number) as [String, String] or Null {
    var espace = texte.find(" ");
    if (espace == null || dc.getTextWidthInPixels(texte, police) <= largeur) {
        return null;
    }
    return [texte.substring(0, espace) as String, texte.substring(espace + 1, texte.length()) as String];
}

// Le texte s'il tient dans la largeur avec cette police, sinon son début suivi d'un point, le plus long qui tient.
function abregerPourLargeur(dc as Dc, texte as String, police as FontType, largeur as Number) as String {
    if (dc.getTextWidthInPixels(texte, police) <= largeur) {
        return texte;
    }
    for (var n = texte.length() - 1; n > 0; n--) {
        var debut = texte.substring(0, n);
        if (debut != null) {
            var court = debut + ".";
            if (dc.getTextWidthInPixels(court, police) <= largeur) {
                return court;
            }
        }
    }
    return texte;
}

// Écrit un texte dont la ligne de base est à y. justification : Graphics.TEXT_JUSTIFY_LEFT, CENTER ou RIGHT.
function ecrireSurLigne(dc as Dc, x as Number, y as Number, police as FontType, texte as String, justification as Number) as Void {
    dc.drawText(x, y - Graphics.getFontAscent(police), police, texte, justification);
}

// Largeur d'un texte découpé par decouperChiffres, écrit par ecrireMixte, en pixels.
function largeurMixte(dc as Dc, chiffres as FontType, lettres as FontType, morceaux as Array<[String, Boolean]>) as Number {
    var largeur = 0;
    for (var i = 0; i < morceaux.size(); i++) {
        largeur += dc.getTextWidthInPixels(morceaux[i][0], morceaux[i][1] ? chiffres : lettres);
    }
    return largeur;
}

// Écrit un texte fait de chiffres et de lettres (« 12,4 km », « 1 h 24 ») sur une même ligne de base : les chiffres
// dans la police de chiffres, le reste dans la police de lettres (du système). Le texte arrive découpé par
// decouperChiffres : qui le mesure aussi ne le découpe qu'une fois.
function ecrireMixte(dc as Dc, x as Number, y as Number, chiffres as FontType, lettres as FontType, morceaux as Array<[String, Boolean]>, justification as Number) as Void {
    var gauche = x;
    if (justification != Graphics.TEXT_JUSTIFY_LEFT) {
        var largeur = largeurMixte(dc, chiffres, lettres, morceaux);
        gauche = justification == Graphics.TEXT_JUSTIFY_CENTER ? x - largeur / 2 : x - largeur;
    }
    for (var i = 0; i < morceaux.size(); i++) {
        var police = morceaux[i][1] ? chiffres : lettres;
        ecrireSurLigne(dc, gauche, y, police, morceaux[i][0], Graphics.TEXT_JUSTIFY_LEFT);
        gauche += dc.getTextWidthInPixels(morceaux[i][0], police);
    }
}

// Un texte de chiffres et de lettres (« 240° OSO », « sans vent ») écrit le plus grand possible dans largeur × hauteur
// (hauteur au-dessus de la ligne de base) : dans la plus grande police du système qui tient, sauf quand elle est plus
// petite que les chiffres moyens et que ceux-ci tiennent ; ses chiffres vont alors en chiffres moyens (ecrireMixte),
// comme les chiffres secondaires des écrans de données, avec les lettres qui leur vont, ou de plus petites quand la
// largeur manque.
function ecrireEnGrand(dc as Dc, palette as Palette, x as Number, y as Number, texte as String, largeur as Number, hauteur as Number, justification as Number) as Void {
    var police = policeTexte(dc, texte, largeur, hauteur);
    var chiffres = false;
    var morceaux = decouperChiffres(texte);
    for (var k = 0; k < morceaux.size(); k++) {
        chiffres = chiffres || morceaux[k][1];
    }
    var debut = POLICES_TEXTE.indexOf(palette.lettresMoyennes(dc));
    var ascentMoyens = Graphics.getFontAscent(palette.moyens);
    if (chiffres && debut >= 0 && ascentMoyens <= hauteur && Graphics.getFontAscent(police) < ascentMoyens) {
        for (var i = debut; i < POLICES_TEXTE.size(); i++) {
            if (largeurMixte(dc, palette.moyens, POLICES_TEXTE[i], morceaux) <= largeur) {
                ecrireMixte(dc, x, y, palette.moyens, POLICES_TEXTE[i], morceaux, justification);
                return;
            }
        }
    }
    ecrireSurLigne(dc, x, y, police, texte, justification);
}

// Un point à la distance r du centre (cx, cy), dans la direction angleDeg comptée depuis le haut dans le sens des
// aiguilles d'une montre.
function pointAuCap(cx as Number, cy as Number, r as Float, angleDeg as Float or Number) as Point2D {
    var a = Math.toRadians(angleDeg);
    return [cx + (r * Math.sin(a)).toNumber(), cy - (r * Math.cos(a)).toNumber()] as Point2D;
}

// Un triangle autour de la direction angleDeg, vu du centre (cx, cy) : la pointe à rPointe, les deux points de la base
// à rBase, de part et d'autre de la direction, à demiAngleDeg chacun.
function triangleAuCap(cx as Number, cy as Number, rPointe as Float, rBase as Float, angleDeg as Float or Number, demiAngleDeg as Number) as Array<Point2D> {
    return [
        pointAuCap(cx, cy, rPointe, angleDeg),
        pointAuCap(cx, cy, rBase, angleDeg - demiAngleDeg),
        pointAuCap(cx, cy, rBase, angleDeg + demiAngleDeg)
    ] as Array<Point2D>;
}

// Un cœur plein, centré en (cx, cy), de la largeur donnée.
function dessinerCoeur(dc as Dc, cx as Number, cy as Number, largeur as Number) as Void {
    var r = largeur / 4;
    if (r < 2) {
        r = 2;
    }
    var haut = cy - r / 2;
    dc.fillCircle(cx - r, haut, r);
    dc.fillCircle(cx + r, haut, r);
    dc.fillPolygon([
        [cx - 2 * r, haut + r / 3],
        [cx + 2 * r, haut + r / 3],
        [cx, cy + 3 * r / 2 + r / 2]
    ] as Array<Point2D>);
}

// La fréquence cardiaque dans un cadre (un rond dessiné) : un cœur au-dessus du nombre, en chiffres
// moyens s'ils tiennent, sinon en police du système.
function dessinerFc(dc as Dc, palette as Palette, fc as Number or Null, x as Number, y as Number, largeur as Number, hauteur as Number) as Void {
    var cx = x + largeur / 2;
    var texte = fc != null ? fc.toString() : MANQUANT;
    var police = palette.moyens;
    if (dc.getTextWidthInPixels("188", police) > largeur * 70 / 100 || Graphics.getFontAscent(police) > hauteur * 36 / 100) {
        police = policeTexte(dc, "188", largeur * 62 / 100, hauteur * 34 / 100);
    }
    var base = y + hauteur * 80 / 100;
    palette.prendreEncre(dc);
    ecrireSurLigne(dc, cx, base, police, texte, Graphics.TEXT_JUSTIFY_CENTER);
    dessinerCoeur(dc, cx, y + hauteur * 28 / 100, largeur * 18 / 100);
}

// Le fond de l'activité choisie (« Sport », « Prêt ») et du nom d'un écran de données, centré en (cx, cy) : une
// pastille de la couleur de l'activité ; puis l'encre blanche de ce qui s'écrit dessus (le logo à prendre est blanc aussi).
function dessinerSelection(dc as Dc, couleur as Number, cx as Number, cy as Number, largeur as Number, hauteur as Number) as Void {
    dc.setColor(couleur, couleur);
    dc.fillRoundedRectangle(cx - largeur / 2, cy - hauteur / 2, largeur, hauteur, hauteur / 2);
    dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
}
