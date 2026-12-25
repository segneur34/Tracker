import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Dessins communs à plusieurs écrans : la pastille de l'activité choisie, l'heure, le repère du vent et les logos des
// activités (montre/logos.mjs).

// La largeur de la pastille de l'activité choisie (« Sport », « Prêt ») sur un écran de largeur w : son contenu et une
// marge, au moins 44 % de l'écran.
function largeurPastille(largeurContenu as Number, w as Number) as Number {
    var largeur = largeurContenu + w * 10 / 100;
    return largeur < w * 44 / 100 ? w * 44 / 100 : largeur;
}

// L'heure de « Général » : sa ligne de base en % de la hauteur, sous la distance et la durée ;
// l'écart en % de la hauteur entre leur ligne de base et le haut de sa police ; sa largeur au plus en % de la largeur
// (la corde du cadran à sa ligne de base, 39 %, moins une marge).
const HEURE_BASE_PC = 96;
const HEURE_ECART_PC = 1;
const HEURE_LARGEUR_PC = 34;

// L'heure de « Général », au milieu, sous la distance et la durée, à l'encre de l'écran, dans la plus grande police du
// système qui tient entre elles et le bord du cadran.
function dessinerHeure(dc as Dc, palette as Palette, g as Gabarit) as Void {
    var w = dc.getWidth();
    var h = dc.getHeight();
    var police = policeTexte(dc, HEURE_LA_PLUS_LARGE, w * HEURE_LARGEUR_PC / 100, h * (HEURE_BASE_PC - g.basBase - HEURE_ECART_PC) / 100);
    palette.prendreEncre(dc);
    ecrireSurLigne(dc, w / 2, h * HEURE_BASE_PC / 100, police, heureDeLaMontre(), Graphics.TEXT_JUSTIFY_CENTER);
}

// Demi-angle de la pointe du repère du vent, vu du centre, en degrés entiers par défaut : une demi-base de 0,085 rayon
// à 0,99 rayon (atan(0,085 / 0,99), 4,91°). Il ne dépend pas de la taille de l'écran.
const DEMI_ANGLE_REPERE_CADRAN_DEG = 4;

// Le repère d'où vient le vent sur « VMG », par rapport à l'avant de la planche (le haut de l'écran), sur le bord du
// cadran, « VMG » n'ayant pas de rond de fréquence cardiaque : un anneau discret, un trait en haut pour l'avant,
// et un triangle qui pointe vers le centre depuis le côté du vent (angle, null sans vent ni allure).
function dessinerRepereVent(dc as Dc, palette as Palette, angle as Number or Null) as Void {
    var w = dc.getWidth();
    var h = dc.getHeight();
    var cx = w / 2;
    var cy = h / 2;
    var r = (w < h ? w : h) / 2;
    dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
    dc.setPenWidth(3);
    dc.drawCircle(cx, cy, r * 95 / 100);
    dc.setPenWidth(1);
    palette.prendreEncreDouce(dc);
    // Court, pour laisser de l'air au-dessus du nom de l'écran, en titre juste dessous.
    dc.fillRoundedRectangle(cx - w / 100 - 1, h * 1 / 100, w * 2 / 100 + 2, h * 4 / 100, 2);
    if (angle == null) {
        return;
    }
    // Le triangle reste dans la bordure : au portant, il passe près de la rangée du bas sans la toucher.
    var rf = r.toFloat();
    palette.prendreEncre(dc);
    dc.fillPolygon(triangleAuCap(cx, cy, rf * 0.87f, rf * 0.99f, angle, DEMI_ANGLE_REPERE_CADRAN_DEG));
}

// Les codes qui ont un logo, dans l'ordre des tableaux de ressourceLogo ; la famille Surf prend celui du surf.
const CODES_LOGOS = [1, 2, 3, 4, 5, 6, 7, 8, FAMILLE_VOILE, FAMILLE_A_PIED, FAMILLE_VELO, FAMILLE_SURF, FAMILLE_ENTRAINEMENT] as Array<Number>;

// La ressource du logo d'une famille ou d'une activité, d'après son code (activiteDeCode), en encre blanche ou noire
// (montre/logos.mjs) ; null pour un code inconnu.
function ressourceLogo(code as Number, blanc as Boolean) as ResourceId or Null {
    var logos = blanc
        ? [Rez.Drawables.LogoWingBlanc, Rez.Drawables.LogoKiteBlanc, Rez.Drawables.LogoPlancheBlanc, Rez.Drawables.LogoSurfBlanc,
            Rez.Drawables.LogoPaddleBlanc, Rez.Drawables.LogoPaddleFoilBlanc, Rez.Drawables.LogoPumpingBlanc, Rez.Drawables.LogoSurfFoilBlanc,
            Rez.Drawables.LogoVoileBlanc, Rez.Drawables.LogoPiedBlanc, Rez.Drawables.LogoVeloBlanc, Rez.Drawables.LogoSurfBlanc, Rez.Drawables.LogoEntrainementBlanc]
        : [Rez.Drawables.LogoWingNoir, Rez.Drawables.LogoKiteNoir, Rez.Drawables.LogoPlancheNoir, Rez.Drawables.LogoSurfNoir,
            Rez.Drawables.LogoPaddleNoir, Rez.Drawables.LogoPaddleFoilNoir, Rez.Drawables.LogoPumpingNoir, Rez.Drawables.LogoSurfFoilNoir,
            Rez.Drawables.LogoVoileNoir, Rez.Drawables.LogoPiedNoir, Rez.Drawables.LogoVeloNoir, Rez.Drawables.LogoSurfNoir, Rez.Drawables.LogoEntrainementNoir];
    // Un code sans logo à lui (bateau, fractionné à vélo) prend celui de sa famille.
    var rang = CODES_LOGOS.indexOf(code == CODE_BATEAU || code == CODE_FRACTIONNE_VELO ? familleDeCode(code) : code);
    return rang >= 0 ? logos[rang] as ResourceId : null;
}

// Le dernier logo chargé, gardé : la boussole se redessine plusieurs fois par seconde.
var logoGardeId as ResourceId or Null = null;
var logoGarde as BitmapResource or Null = null;

// Le logo d'une activité, en encre blanche ou noire, chargé une fois tant qu'on redemande le même. Le seul chemin des
// écrans vers un logo, avec placeDuLogo et dessinerLogo, communs à « Sport », « Prêt » et la boussole.
function logoDe(activite as Activite, blanc as Boolean) as BitmapResource or Null {
    var id = ressourceLogo(activite.codeFit, blanc);
    if (id == null) {
        return null;
    }
    var garde = logoGarde;
    if (garde != null && logoGardeId == id) {
        return garde;
    }
    var charge = WatchUi.loadResource(id) as BitmapResource;
    logoGardeId = id;
    logoGarde = charge;
    return charge;
}

// La largeur que prend un logo devant le nom d'une activité, l'écart compris ; rien sans logo, la place revenant au nom.
function placeDuLogo(logo as BitmapResource or Null, ecart as Number) as Number {
    return logo != null ? logo.getWidth() + ecart : 0;
}

// Le logo d'une activité devant son nom, son bord gauche à gauche, centré en hauteur sur cy ; rend où commence le nom,
// gauche lui-même sans logo.
function dessinerLogo(dc as Dc, logo as BitmapResource or Null, gauche as Number, cy as Number, ecart as Number) as Number {
    if (logo == null) {
        return gauche;
    }
    dc.drawBitmap(gauche, cy - logo.getHeight() / 2, logo);
    return gauche + logo.getWidth() + ecart;
}
