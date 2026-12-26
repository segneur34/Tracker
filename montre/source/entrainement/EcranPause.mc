import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// La pause pendant un timer (éléments 353 et 354, maquette acceptée le 26/12) : ce que fait le haut droit, l'écran où l'on
// choisit ce qui s'arrête, le signe qui dit si l'on enregistre et le petit logo du haut droit.

// Couleurs du signe, jamais seules : une forme et des mots les accompagnent.
const ROUGE_ENREGISTRE = 0xFF3B30;
const AMBRE_PAUSE = 0xFFC21A;

// Ce que fait un appui sur le haut droit ; le seul endroit qui en décide. Sans timer en cours, comme toujours : démarrer,
// mettre en pause ou reprendre tout de suite (:direct). Avec un timer : tout reprendre si quelque chose est en pause
// (:reprendre), sinon ouvrir l'écran de choix (:choisir), où un second appui met le timer seul en pause (:pauseTimer).
function actionHautDroit(timerActif as Boolean, enPause as Boolean, choixOuvert as Boolean) as Symbol {
    if (!timerActif) {
        return :direct;
    }
    if (enPause) {
        return :reprendre;
    }
    return choixOuvert ? :pauseTimer : :choisir;
}

// Ce que propose le milieu gauche de l'écran de choix : tout mettre en pause (:tout), ou, si personne n'enregistre,
// enregistrer sur la montre (:ici).
function choixMilieuGauche(vraiment as Boolean, telephone as Number) as Symbol {
    return vraiment || telephone == ENR_COURS ? :tout : :ici;
}

// Est-ce que j'enregistre ? La session d'ici d'abord : elle enregistre (:enregistre, lu dans la montre elle-même) ou elle
// est en pause (:pause) ; sinon celle du téléphone, en cours (:tel) ou en pause (:telPause) ; sinon personne (:non).
function signeEnregistrement(etat as EtatSession, vraiment as Boolean, telephone as Number) as Symbol {
    if (vraiment) {
        return :enregistre;
    }
    if (etat == EN_PAUSE) {
        return :pause;
    }
    if (telephone == ENR_COURS) {
        return :tel;
    }
    return telephone == ENR_PAUSE ? :telPause : :non;
}

// Les lignes du menu de l'application pendant un timer, d'après celles d'une session ordinaire (lignesDuMenu). Sans
// session ici, « Passer » et « Arrêter le timer » s'y trouvent directement, avant « Quitter » ; sinon une ligne « Timer » y
// mène. depuisChoix : ouvert par l'écran de choix, dont le bas droit fait déjà le retour. reste : quelque chose est en
// pause et autre chose tourne encore, « Tout mettre en pause » vient alors en tête.
function lignesDuMenuTimer(lignes as Array<Symbol>, etat as EtatSession, depuisChoix as Boolean, reste as Boolean) as Array<Symbol> {
    var choix = [] as Array<Symbol>;
    if (reste) {
        choix.add(:tout);
    }
    for (var i = 0; i < lignes.size(); i++) {
        var id = lignes[i];
        if (id == :quitter) {
            choix.addAll([:passer, :arreterTimer] as Array<Symbol>);
        } else if (depuisChoix && id == :enregistrer) {
            choix.add(:timer);
        }
        if (!depuisChoix || (id != :retour && id != :quitter)) {
            choix.add(id);
        }
    }
    if (!depuisChoix && etat != AVANT_DEPART) {
        choix.add(:timer);
    }
    return choix;
}

// Deux barres, « pause » : bord gauche x, centre cy, hauteur donnée ; largeurBarres en donne la largeur.
function dessinerBarres(dc as Dc, x as Number, cy as Number, hauteur as Number) as Void {
    var l = hauteur * 30 / 100;
    dc.fillRectangle(x, cy - hauteur / 2, l, hauteur);
    dc.fillRectangle(x + largeurBarres(hauteur) - l, cy - hauteur / 2, l, hauteur);
}

function largeurBarres(hauteur as Number) as Number {
    return hauteur * 84 / 100;
}

// Le petit logo à côté du bouton du haut à droite, sur tous les écrans tant qu'un timer court : deux barres quand il met en
// pause, un triangle quand il reprend. Entre le rond de la fréquence cardiaque de « Général » et l'anneau du timer.
function dessinerLogoHautDroit(dc as Dc, palette as Palette, enPause as Boolean) as Void {
    var w = dc.getWidth();
    var cy = dc.getHeight() * 30 / 100;
    var hauteur = w * 6 / 100;
    var gauche = w * 885 / 1000 - largeurBarres(hauteur) / 2;
    palette.prendreEncre(dc);
    if (enPause) {
        dc.fillPolygon([[gauche, cy - hauteur / 2], [gauche + largeurBarres(hauteur), cy], [gauche, cy + hauteur / 2]] as Array<Point2D>);
    } else {
        dessinerBarres(dc, gauche, cy, hauteur);
    }
}

// Ce que « Timer » et l'écran de choix ont en commun : l'anneau de la phase, le signe de l'enregistrement et la fréquence
// cardiaque en bas.
class EcranFractionne extends EcranDonnees {

    function initialize() {
        EcranDonnees.initialize();
    }

    // L'anneau : ce qui reste de la phase, depuis le haut, dans le sens des aiguilles d'une montre.
    function dessinerAnneau(dc as Dc, c as CourseTimer, phase as PhaseTimer) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        // Douze pixels sur 390 : la même part de l'écran partout, les mots des bords tiennent alors à l'intérieur.
        var trait = w * 31 / 1000;
        var r = (w < h ? w : h) / 2 - trait / 2 - 1;
        dc.setPenWidth(trait);
        dc.setColor(0x33383D, Graphics.COLOR_TRANSPARENT);
        dc.drawCircle(w / 2, h / 2, r);
        var degres = ((phase.finMs - c.ecouleMs).toFloat() * 360 / (phase.finMs - phase.debutMs)).toNumber();
        if (degres > 0) {
            dc.setColor(couleurDePhase(phase), Graphics.COLOR_TRANSPARENT);
            if (degres >= 360) {
                dc.drawCircle(w / 2, h / 2, r);
            } else {
                dc.drawArc(w / 2, h / 2, r, Graphics.ARC_CLOCKWISE, 90, (450 - degres) % 360);
            }
        }
        dc.setPenWidth(1);
    }

    // Est-ce que j'enregistre ? Sous le titre, toujours au même endroit : un signe, des mots et une couleur. « N'enregistre
    // pas », en encre inversée, est le plus voyant.
    function dessinerSigne(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var signe = signeEnregistrement(enregistreur.etat, enregistreur.enregistreVraiment(), enregistreur.timer.telephone);
        var texte = Rez.Strings.SigneNon as ResourceId;
        if (signe == :enregistre) {
            texte = Rez.Strings.SigneEnregistre;
        } else if (signe == :pause) {
            texte = Rez.Strings.SignePause;
        } else if (signe == :tel) {
            texte = Rez.Strings.SigneTel;
        } else if (signe == :telPause) {
            texte = Rez.Strings.SigneTelPause;
        }
        var mots = WatchUi.loadResource(texte) as String;
        var cy = h * 187 / 1000;
        var police = policeTexte(dc, mots, w * 56 / 100, h * 8 / 100);
        var hauteur = dc.getFontHeight(police);
        if (signe == :non) {
            // Un peu moins haut que la police, pour ne toucher ni le titre ni la phase.
            dessinerMotInverse(dc, palette, cy, police, hauteur * 90 / 100, mots, 6);
            return;
        }
        var largeur = dc.getTextWidthInPixels(mots, police);
        if (signe == :tel) {
            palette.prendreEncre(dc);
            dc.setPenWidth(2);
            dc.drawRoundedRectangle(w / 2 - largeur / 2 - w * 3 / 100, cy - hauteur / 2, largeur + w * 6 / 100, hauteur, hauteur / 2);
            dc.setPenWidth(1);
            dc.drawText(w / 2, cy, police, mots, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }
        var cote = w * 4 / 100;
        // Trop large pour tenir dans l'anneau à cette hauteur (les plus grands écrans, aux lettres plus larges) : en abrégé.
        if (signe == :pause && largeur > w * 63 / 100) {
            mots = WatchUi.loadResource(Rez.Strings.SignePauseCourt) as String;
            police = policeTexte(dc, mots, w * 56 / 100, h * 8 / 100);
            largeur = dc.getTextWidthInPixels(mots, police);
        }
        var gauche = w / 2 - (cote + w * 2 / 100 + largeur) / 2;
        if (signe == :enregistre) {
            dc.setColor(ROUGE_ENREGISTRE, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(gauche + cote / 2, cy, cote / 2);
            palette.prendreEncre(dc);
        } else {
            dc.setColor(AMBRE_PAUSE, Graphics.COLOR_TRANSPARENT);
            dessinerBarres(dc, gauche, cy, cote);
        }
        dc.drawText(gauche + cote + w * 2 / 100, cy, police, mots, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // La fréquence cardiaque, en bas : un cœur et son nombre.
    function dessinerCoeurDuBas(dc as Dc, palette as Palette, fc as Number or Null) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var valeur = fc != null ? fc.toString() : MANQUANT;
        var police = policeTexte(dc, "188", w * 20 / 100, h * 8 / 100);
        var largeur = dc.getTextWidthInPixels(valeur, police);
        var coeur = w * 6 / 100;
        var gauche = w / 2 - (coeur + w * 2 / 100 + largeur) / 2;
        palette.prendreEncre(dc);
        dessinerCoeur(dc, gauche + coeur / 2, h * 90 / 100 - Graphics.getFontAscent(police) * 40 / 100, coeur);
        ecrireSurLigne(dc, gauche + coeur + w * 2 / 100, h * 90 / 100, police, valeur, Graphics.TEXT_JUSTIFY_LEFT);
    }
}

// L'écran de choix, ouvert par le haut droit pendant un timer. Rien n'est encore arrêté : le décompte reste vivant au
// milieu, et chaque choix est écrit à côté de son bouton. En haut à droite, la pause du timer seul ; au milieu à gauche,
// tout, timer et enregistrement des deux côtés, ou « enregistrer ici » quand personne n'enregistre (il ne s'intitule alors
// pas « Pause ») ; en bas à gauche le menu ; en bas à droite le retour, sans rien changer.
class EcranPause extends EcranFractionne {

    function initialize() {
        EcranFractionne.initialize();
    }

    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var c = enregistreur.timer.courant();
        var phase = c != null ? phaseA(c.blocs, c.ecouleMs) : null;
        palette.effacer(dc);
        if (c == null || phase == null) {
            return;
        }
        var ici = choixMilieuGauche(enregistreur.enregistreVraiment(), enregistreur.timer.telephone) == :ici;
        dessinerAnneau(dc, c, phase);
        dessinerSigne(dc, enregistreur, palette);
        var signe = w * 5 / 100;
        var ecart = w * 2 / 100;
        var centre = Graphics.TEXT_JUSTIFY_VCENTER;
        // Le haut droit.
        var mot = WatchUi.loadResource(Rez.Strings.ChoixTimer) as String;
        var police = policeTexte(dc, mot, w * 22 / 100, h * 9 / 100);
        palette.prendreEncre(dc);
        dc.drawText(w * 91 / 100, h * 34 / 100, police, mot, Graphics.TEXT_JUSTIFY_RIGHT | centre);
        dessinerBarres(dc, w * 91 / 100 - dc.getTextWidthInPixels(mot, police) - ecart - largeurBarres(signe), h * 34 / 100, signe);
        // Le milieu gauche, et la place qu'il laisse au décompte.
        var gauche = w * 6 / 100;
        var fin = gauche;
        if (ici) {
            var haut = WatchUi.loadResource(Rez.Strings.ChoixEnregistrer) as String;
            var bas = WatchUi.loadResource(Rez.Strings.ChoixIci) as String;
            var petite = policeTexte(dc, haut, w * 28 / 100, h * 8 / 100);
            var pas = dc.getFontHeight(petite) / 2;
            dc.drawText(gauche, h / 2 - pas, petite, haut, Graphics.TEXT_JUSTIFY_LEFT | centre);
            dc.drawText(gauche + signe + ecart, h / 2 + pas, petite, bas, Graphics.TEXT_JUSTIFY_LEFT | centre);
            dc.setColor(ROUGE_ENREGISTRE, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(gauche + signe / 2, h / 2 + pas, signe * 40 / 100);
            fin = gauche + dc.getTextWidthInPixels(haut, petite);
        } else {
            var tout = WatchUi.loadResource(Rez.Strings.ChoixTout) as String;
            var policeTout = policeTexte(dc, tout, w * 20 / 100, h * 9 / 100);
            dessinerBarres(dc, gauche, h / 2, signe);
            dc.drawText(gauche + largeurBarres(signe) + ecart, h / 2, policeTout, tout, Graphics.TEXT_JUSTIFY_LEFT | centre);
            fin = gauche + largeurBarres(signe) + ecart + dc.getTextWidthInPixels(tout, policeTout);
        }
        // Le bas, plus discret : menu à gauche, retour à droite.
        palette.prendreEncreDouce(dc);
        var menu = WatchUi.loadResource(Rez.Strings.ChoixMenu) as String;
        dc.drawText(w * 10 / 100, h * 68 / 100, policeTexte(dc, menu, w * 20 / 100, h * 8 / 100), menu, Graphics.TEXT_JUSTIFY_LEFT | centre);
        var retour = WatchUi.loadResource(Rez.Strings.RetourFamilles) as String;
        dc.drawText(w * 87 / 100, h * 745 / 1000, policeTexte(dc, retour, w * 22 / 100, h * 8 / 100), retour, Graphics.TEXT_JUSTIFY_RIGHT | centre);
        // Le décompte, centré dans ce qui reste à droite du choix du milieu ; dessous la phase et la répétition.
        var droite = w * 95 / 100;
        fin += ecart;
        var milieu = (fin + droite) / 2;
        var temps = formaterReste(phase.finMs - c.ecouleMs);
        palette.prendreEncre(dc);
        dc.drawText(milieu, h * 51 / 100, policeQuiTient(dc, POLICES_NOMBRES, temps, droite - fin, h * 22 / 100), temps, Graphics.TEXT_JUSTIFY_CENTER | centre);
        var ligne = nomDePhase(phase);
        if (phase.sorte == PHASE_TRAVAIL || phase.sorte == PHASE_REPOS) {
            ligne += " " + phase.rep + " / " + phase.sur;
        }
        dc.setColor(couleurDePhase(phase), Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, w * 56 / 100, h * 67 / 100, policeTexte(dc, ligne, w * 50 / 100, h * 8 / 100), ligne, Graphics.TEXT_JUSTIFY_CENTER);
        dessinerCoeurDuBas(dc, palette, enregistreur.fcBpm);
        dessinerNom(dc, enregistreur.activiteCourante().couleur, palette.gabarit(true), WatchUi.loadResource(ici ? Rez.Strings.NomTimer : Rez.Strings.EnPause) as String);
    }
}
