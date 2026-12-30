import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Couleurs des phases, sur l'anneau et le nom : celles du téléphone en thème sombre (src/theme/tokens.css), l'orange
// éclairci pour se lire sur le noir.
const COULEUR_TRAVAIL = 0xFF8A2B;
const COULEUR_REPOS = 0x5CB860;
const COULEUR_AUTRE = 0xC3CAD2;

// Polices de nombres du système, qui ont les deux-points du décompte, de la plus grande à la plus petite.
const POLICES_NOMBRES = [
    Graphics.FONT_NUMBER_THAI_HOT,
    Graphics.FONT_NUMBER_HOT,
    Graphics.FONT_NUMBER_MEDIUM,
    Graphics.FONT_NUMBER_MILD
] as Array<FontType>;
// Celles du temps restant sous la vitesse, plus petit.
const POLICES_TEMPS = [
    Graphics.FONT_NUMBER_MEDIUM,
    Graphics.FONT_NUMBER_MILD,
    Graphics.FONT_LARGE,
    Graphics.FONT_MEDIUM,
    Graphics.FONT_SMALL
] as Array<FontType>;

// Écran « Timer » : l'anneau de la phase, au bord du cadran, qui se vide avec son décompte ; en titre le nom de l'écran,
// le signe qui dit si l'on enregistre, puis la phase, le temps qu'il lui reste en très grand, la répétition, ce qui vient
// ensuite et la fréquence cardiaque. Le même que la carte du compteur sur le téléphone (IntervalRing.tsx). Il se montre
// aussi sans session, quand le timer seul a été lancé au téléphone. En session, dès que le GPS donne une position, la
// vitesse prend le milieu (milieuDuTimer, VitesseRepetition.mc).
class EcranTimer extends EcranFractionne {

    hidden var _nom as String;

    function initialize() {
        EcranFractionne.initialize();
        _nom = WatchUi.loadResource(Rez.Strings.NomTimer) as String;
    }

    function nom() as Symbol {
        return :timer;
    }

    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        palette.effacer(dc);
        var c = enregistreur.timer.courant();
        var phase = c != null ? phaseA(c.blocs, c.ecouleMs) : null;
        if (c != null && phase != null && c.actif()) {
            dessinerPhase(dc, enregistreur, palette, c, phase);
        } else if (pauseDemandee) {
            // Le timer fini ou arrêté, le haut droit demande la pause de la session, comme sur les autres écrans.
            dessinerPauseDemandee(dc, palette, palette.gabarit(true));
        } else if (enregistreur.enregistrementPerdu()) {
            dessinerNonEnregistre(dc, palette, palette.gabarit(true), false);
        } else {
            var texte = WatchUi.loadResource(c == null ? Rez.Strings.AucunTimer : (c.etat == TIMER_FINI ? Rez.Strings.TimerFini : Rez.Strings.TimerArrete)) as String;
            palette.prendreEncre(dc);
            dc.drawText(w / 2, h * 45 / 100, policeTexte(dc, texte, w * 80 / 100, h * 12 / 100), texte, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            // Finie sans repos après sa dernière répétition : sa moyenne ne se verrait nulle part ailleurs.
            var ms = c != null && c.etat == TIMER_FINI ? enregistreur.moyenneDeRepetition(c) : null;
            if (ms != null) {
                dessinerDerniereRepetition(dc, enregistreur, palette, ms);
            }
        }
        dessinerSigne(dc, enregistreur, palette);
        // En bas : ce que le téléphone ne suit pas, sinon la fréquence cardiaque.
        var aide = aideDuTelephone();
        if (aide != null) {
            var mots = WatchUi.loadResource(aide) as String;
            palette.prendreEncreDouce(dc);
            ecrireSurLigne(dc, w / 2, h * 90 / 100, policeTexte(dc, mots, w * 52 / 100, h * 7 / 100), mots, Graphics.TEXT_JUSTIFY_CENTER);
        } else {
            dessinerCoeurDuBas(dc, palette, enregistreur.fcBpm);
        }
        dessinerNom(dc, enregistreur.activiteCourante().couleur, palette.gabarit(true), _nom);
    }

    // Sous « Séance terminée » : la moyenne de la dernière répétition, en chiffres moyens.
    hidden function dessinerDerniereRepetition(dc as Dc, enregistreur as Enregistreur, palette as Palette, ms as Float) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var noeuds = enregistreur.activiteCourante().enNoeuds();
        var libelle = WatchUi.loadResource(Rez.Strings.DerniereRepetition) as String;
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, w / 2, h * 60 / 100, policeTexte(dc, libelle, w * 76 / 100, h * 7 / 100), libelle, Graphics.TEXT_JUSTIFY_CENTER);
        palette.prendreEncre(dc);
        var morceaux = decouperChiffres(noeuds ? formaterNoeuds(ms, palette.separateur) + " " + palette.noeuds : formaterKmh(ms, palette.separateur) + " " + palette.kmh);
        ecrireMixte(dc, w / 2, h * 72 / 100, palette.moyens, palette.lettresMoyennes(dc), morceaux, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // Le téléphone enregistre encore malgré la pause d'ici, ou ne suit pas le timer : il faut l'ouvrir (Liaison) ; rien sans
    // application en marche (essais).
    hidden function aideDuTelephone() as ResourceId or Null {
        var liaison = liaisonDeLApplication();
        if (liaison == null) {
            return null;
        }
        if (liaison.telephoneEnregistreEncore()) {
            return Rez.Strings.TelephoneEnregistreEncore;
        }
        return liaison.telephoneMuet() ? Rez.Strings.OuvrirTelephone : null;
    }

    hidden function dessinerPhase(dc as Dc, enregistreur as Enregistreur, palette as Palette, c as CourseTimer, phase as PhaseTimer) as Void {
        dessinerAnneau(dc, c, phase);
        var milieu = milieuDuTimer(c, phase, enregistreur.etat, enregistreur.positionsVues);
        if (milieu == :temps) {
            dessinerTemps(dc, palette, c, phase);
        } else {
            dessinerVitesse(dc, enregistreur, palette, c, phase, milieu == :moyenne);
        }
    }

    // La vitesse au milieu, à la place qu'elle a sur « Général » : celle du moment, ou au repos la moyenne de la répétition
    // finie, dite au-dessus. La phase et sa répétition sur une ligne, le temps restant dessous, à la couleur de la phase.
    hidden function dessinerVitesse(dc as Dc, enregistreur as Enregistreur, palette as Palette, c as CourseTimer, phase as PhaseTimer, moyenne as Boolean) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var couleur = couleurDePhase(phase);
        var ligne = nomDePhase(phase);
        if (phase.sorte == PHASE_TRAVAIL || phase.sorte == PHASE_REPOS) {
            ligne += "  " + phase.rep + " / " + phase.sur + (phase.series > 1 ? "  ·  S" + phase.serie : "");
        }
        dc.setColor(couleur, Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, w / 2, h * 305 / 1000, policeTexte(dc, ligne, w * 62 / 100, h * 9 / 100), ligne, Graphics.TEXT_JUSTIFY_CENTER);
        if (moyenne) {
            var libelle = WatchUi.loadResource(Rez.Strings.MoyenneRepetition) as String;
            palette.prendreEncreDouce(dc);
            // Un peu à gauche : sa fin toucherait sinon le logo du haut droit.
            ecrireSurLigne(dc, w * 47 / 100, h * 365 / 1000, policeTexte(dc, libelle, w * 74 / 100, h * 6 / 100), libelle, Graphics.TEXT_JUSTIFY_CENTER);
        }
        var noeuds = enregistreur.activiteCourante().enNoeuds();
        var ms = moyenne ? enregistreur.moyenneDeRepetition(c) : enregistreur.vitesseDuMoment();
        var valeur = noeuds ? formaterNoeuds(ms, palette.separateur) : formaterKmh(ms, palette.separateur);
        // La queue de la virgule descend jusqu'au temps restant : l'une sous le libellé, l'autre au ras du cœur.
        var base = h * 65 / 100;
        palette.prendreEncre(dc);
        if (valeur.equals(MANQUANT)) {
            ecrireSurLigne(dc, w / 2, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_CENTER);
        } else {
            // L'unité à droite, à l'intérieur de l'anneau.
            var x = w * 43 / 100;
            ecrireSurLigne(dc, x, base, palette.grands, valeur, Graphics.TEXT_JUSTIFY_CENTER);
            var unite = noeuds ? palette.noeuds : palette.kmh;
            var gauche = x + dc.getTextWidthInPixels(valeur, palette.grands) / 2 + w * 2 / 100;
            palette.prendreEncreDouce(dc);
            ecrireSurLigne(dc, gauche, base, policeTexte(dc, unite, w * 91 / 100 - gauche, h * 9 / 100), unite, Graphics.TEXT_JUSTIFY_LEFT);
        }
        var temps = formaterReste(phase.finMs - c.ecouleMs);
        dc.setColor(couleur, Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, w / 2, h * 82 / 100, policeQuiTient(dc, POLICES_TEMPS, temps, w * 50 / 100, h * 14 / 100), temps, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // Le temps restant au milieu, en très grand : sans GPS, en pause, au départ.
    hidden function dessinerTemps(dc as Dc, palette as Palette, c as CourseTimer, phase as PhaseTimer) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var couleur = couleurDePhase(phase);
        var enPause = c.etat == TIMER_PAUSE;
        var reste = phase.finMs - c.ecouleMs;
        // La phase, ou la pause du timer, entre le signe de l'enregistrement et le logo du haut droit.
        var nomPhase = enPause ? WatchUi.loadResource(Rez.Strings.EnPause) as String : nomDePhase(phase);
        dc.setColor(enPause ? palette.encre : couleur, Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, w / 2, h * 32 / 100, policeTexte(dc, nomPhase, w * 60 / 100, h * 11 / 100), nomPhase, Graphics.TEXT_JUSTIFY_CENTER);
        // Le temps restant.
        var temps = formaterReste(reste);
        palette.prendreEncre(dc);
        dc.drawText(w / 2, h * 48 / 100, policeQuiTient(dc, POLICES_NOMBRES, temps, w * 78 / 100, h * 32 / 100), temps, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        // La répétition, et la série quand il y en a plusieurs.
        if (phase.sorte == PHASE_TRAVAIL || phase.sorte == PHASE_REPOS) {
            var rep = phase.rep.toString() + " / " + phase.sur;
            if (phase.series > 1) {
                rep = (WatchUi.loadResource(Rez.Strings.Serie) as String) + " " + phase.serie + "  ·  " + rep;
            }
            palette.prendreEncre(dc);
            ecrireSurLigne(dc, w / 2, h * 72 / 100, policeTexte(dc, rep, w * 74 / 100, h * 9 / 100), rep, Graphics.TEXT_JUSTIFY_CENTER);
        }
        // Ce qui vient ensuite, avec sa durée.
        var suite = phaseA(c.blocs, phase.finMs);
        var ensuite = suite != null
            ? (WatchUi.loadResource(Rez.Strings.Ensuite) as String) + " " + nomDePhase(suite) + " " + formaterReste(suite.finMs - suite.debutMs)
            : WatchUi.loadResource(Rez.Strings.DernierePhase) as String;
        palette.prendreEncreDouce(dc);
        ecrireSurLigne(dc, w / 2, h * 80 / 100, policeTexte(dc, ensuite, w * 70 / 100, h * 6 / 100), ensuite, Graphics.TEXT_JUSTIFY_CENTER);
    }
}

function couleurDePhase(phase as PhaseTimer) as Number {
    return phase.sorte == PHASE_TRAVAIL ? COULEUR_TRAVAIL : (phase.sorte == PHASE_REPOS ? COULEUR_REPOS : COULEUR_AUTRE);
}

// Le nom d'une phase, dans la langue de la montre.
function nomDePhase(phase as PhaseTimer) as String {
    var libres = [Rez.Strings.Echauffement, Rez.Strings.Recuperation, Rez.Strings.RetourAuCalme] as Array<ResourceId>;
    var mot = Rez.Strings.PhaseDepart as ResourceId;
    if (phase.sorte == PHASE_TRAVAIL) {
        mot = Rez.Strings.PhaseTravail;
    } else if (phase.sorte == PHASE_REPOS) {
        mot = Rez.Strings.PhaseRepos;
    } else if (phase.sorte == PHASE_LIBRE) {
        mot = phase.libre < libres.size() ? libres[phase.libre] : Rez.Strings.PhaseLibre;
    }
    return WatchUi.loadResource(mot) as String;
}

// Le menu du timer (bas droit) : pause, passer, arrêter pour un timer qui court (sans la pause quand on vient du menu de
// l'application, avecPause faux : le haut droit la commande) ; sinon les séances du téléphone, à lancer tout de suite.
// avantDepart : la séance se choisit pour la session à venir, « sans timer » compris.
function ouvrirMenuTimer(enregistreur as Enregistreur, avantDepart as Boolean, avecPause as Boolean) as Void {
    var timer = enregistreur.timer;
    var menu = new WatchUi.Menu2({:title => avantDepart ? Rez.Strings.TitreSeance : Rez.Strings.TitreTimer});
    var c = avantDepart ? null : timer.courant();
    if (c != null && c.actif()) {
        if (avecPause) {
            menu.addItem(new WatchUi.MenuItem(Rez.Strings.TimerPause, null, CMD_PAUSE, null));
        }
        menu.addItem(new WatchUi.MenuItem(Rez.Strings.TimerPasser, null, CMD_PASSER, null));
        menu.addItem(new WatchUi.MenuItem(Rez.Strings.TimerArreter, null, CMD_ARRETER, null));
    } else {
        ajouterSeances(menu, timer.seances);
        if (avantDepart) {
            menu.addItem(new WatchUi.MenuItem(Rez.Strings.SansTimer, null, :sans, null));
        }
    }
    WatchUi.pushView(menu, new MenuTimerBoutons(enregistreur, avantDepart), WatchUi.SLIDE_UP);
}

// Une ligne par séance : son nom, sa durée dessous.
function ajouterSeances(menu as WatchUi.Menu2, seances as Array<Seance>) as Void {
    for (var i = 0; i < seances.size(); i++) {
        var seance = seances[i];
        menu.addItem(new WatchUi.MenuItem(seance.nom, formaterReste(dureeSeance(seance.blocs) - TIMER_DEPART_MS), seance, null));
    }
}

// La liste des timers de muscu, ouverte par la ligne « Timer » d'Entraînement (Ouverture) : l'un d'eux part tout de suite,
// sans enregistrement ni attente du GPS, et se montre aussi au téléphone.
function ouvrirMenuDesTimers(enregistreur as Enregistreur) as Void {
    var menu = new WatchUi.Menu2({:title => Rez.Strings.TitreTimer});
    ajouterSeances(menu, enregistreur.timer.timers);
    var app = Application.getApp() as TrackerApp;
    app.timersMontres = true;
    WatchUi.pushView(menu, new MenuTimerBoutons(enregistreur, false), WatchUi.SLIDE_UP);
}

class MenuTimerBoutons extends WatchUi.Menu2InputDelegate {

    hidden var _enregistreur as Enregistreur;
    hidden var _avantDepart as Boolean;

    function initialize(enregistreur as Enregistreur, avantDepart as Boolean) {
        Menu2InputDelegate.initialize();
        _enregistreur = enregistreur;
        _avantDepart = avantDepart;
    }

    function onBack() as Void {
        var app = Application.getApp() as TrackerApp;
        app.timersMontres = false;
        WatchUi.popView(WatchUi.SLIDE_DOWN);
    }

    function onSelect(choix as WatchUi.MenuItem) as Void {
        var app = Application.getApp() as TrackerApp;
        app.timersMontres = false;
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        choisirDansMenuTimer(_enregistreur, choix.getId() as Object, _avantDepart);
    }
}

// Un choix du menu du timer, le menu déjà refermé : une séance, une commande, ou « sans timer ».
function choisirDansMenuTimer(enregistreur as Enregistreur, id as Object, avantDepart as Boolean) as Void {
    var timer = enregistreur.timer;
    // Le téléphone a pu faire partir la session pendant que ce menu était ouvert (élément 377) : la séance part alors tout de
    // suite, sauf si un timer court déjà.
    var parti = enregistreur.etat != AVANT_DEPART;
    if (avantDepart && (!parti || !(id instanceof Seance) || timer.actif())) {
        timer.choisie = !parti && id instanceof Seance ? id : null;
    } else if (id instanceof Seance) {
        timer.lancer(id);
        enregistreur.ouverture.quitterTimer(enregistreur);
        enregistreur.relierAuTimer();
        montrerLeTimer();
    } else {
        timer.commander(id as CommandeTimer);
        montrerLeTimer();
    }
    WatchUi.requestUpdate();
}
