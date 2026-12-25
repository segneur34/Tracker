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

// Écran « Timer » : l'anneau de la phase, au bord du cadran, qui se vide avec son décompte ; en titre le nom de l'écran,
// puis la phase, le temps qu'il lui reste en très grand, la répétition, ce qui vient ensuite et la fréquence cardiaque.
// Le même que la carte du compteur sur le téléphone (IntervalRing.tsx). Il se montre aussi sans session, quand le timer
// seul a été lancé au téléphone.
class EcranTimer extends EcranDonnees {

    hidden var _nom as String;

    function initialize() {
        EcranDonnees.initialize();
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
        } else {
            var texte = WatchUi.loadResource(c == null ? Rez.Strings.AucunTimer : (c.etat == TIMER_FINI ? Rez.Strings.TimerFini : Rez.Strings.TimerArrete)) as String;
            palette.prendreEncre(dc);
            dc.drawText(w / 2, h * 45 / 100, policeTexte(dc, texte, w * 80 / 100, h * 12 / 100), texte, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        // En bas : la session en pause d'abord, puis le téléphone à ouvrir, sinon la fréquence cardiaque.
        palette.prendreEncreDouce(dc);
        var aide = null as ResourceId or Null;
        if (enregistreur.etat == EN_PAUSE) {
            aide = Rez.Strings.SessionEnPause;
        } else if (telephoneAOuvrir()) {
            aide = Rez.Strings.OuvrirTelephone;
        }
        if (aide != null) {
            var mots = WatchUi.loadResource(aide) as String;
            ecrireSurLigne(dc, w / 2, h * 90 / 100, policeTexte(dc, mots, w * 52 / 100, h * 7 / 100), mots, Graphics.TEXT_JUSTIFY_CENTER);
        } else {
            var fc = enregistreur.fcBpm;
            var valeur = fc != null ? fc.toString() : MANQUANT;
            var police = policeTexte(dc, "188", w * 20 / 100, h * 8 / 100);
            var largeur = dc.getTextWidthInPixels(valeur, police);
            var coeur = w * 6 / 100;
            var gauche = w / 2 - (coeur + w * 2 / 100 + largeur) / 2;
            palette.prendreEncre(dc);
            dessinerCoeur(dc, gauche + coeur / 2, h * 90 / 100 - Graphics.getFontAscent(police) * 40 / 100, coeur);
            ecrireSurLigne(dc, gauche + coeur + w * 2 / 100, h * 90 / 100, police, valeur, Graphics.TEXT_JUSTIFY_LEFT);
        }
        dessinerNom(dc, enregistreur.activiteCourante().couleur, palette.gabarit(true), _nom);
    }

    // Vrai si le timer d'ici court sans que le téléphone suive (Liaison) ; jamais sans application en marche (essais).
    hidden function telephoneAOuvrir() as Boolean {
        var liaison = liaisonDeLApplication();
        return liaison != null && liaison.telephoneMuet();
    }

    hidden function dessinerPhase(dc as Dc, enregistreur as Enregistreur, palette as Palette, c as CourseTimer, phase as PhaseTimer) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var couleur = couleurDePhase(phase);
        var enPause = c.etat == TIMER_PAUSE;
        var reste = phase.finMs - c.ecouleMs;
        // L'anneau : ce qui reste de la phase, depuis le haut, dans le sens des aiguilles d'une montre.
        var r = (w < h ? w : h) / 2 - 7;
        dc.setPenWidth(12);
        dc.setColor(0x33383D, Graphics.COLOR_TRANSPARENT);
        dc.drawCircle(w / 2, h / 2, r);
        var degres = (reste.toFloat() * 360 / (phase.finMs - phase.debutMs)).toNumber();
        if (degres > 0) {
            dc.setColor(couleur, Graphics.COLOR_TRANSPARENT);
            if (degres >= 360) {
                dc.drawCircle(w / 2, h / 2, r);
            } else {
                dc.drawArc(w / 2, h / 2, r, Graphics.ARC_CLOCKWISE, 90, (450 - degres) % 360);
            }
        }
        dc.setPenWidth(1);
        // La phase, ou la pause du timer.
        var nomPhase = enPause ? WatchUi.loadResource(Rez.Strings.EnPause) as String : nomDePhase(phase);
        dc.setColor(enPause ? palette.encre : couleur, Graphics.COLOR_TRANSPARENT);
        ecrireSurLigne(dc, w / 2, h * 31 / 100, policeTexte(dc, nomPhase, w * 66 / 100, h * 11 / 100), nomPhase, Graphics.TEXT_JUSTIFY_CENTER);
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

// Le menu du timer (bas droit) : pause ou reprise, passer, arrêter pour un timer lancé ; sinon les séances du téléphone, à
// lancer tout de suite. avantDepart : la séance se choisit pour la session à venir, « sans timer » compris.
function ouvrirMenuTimer(enregistreur as Enregistreur, avantDepart as Boolean) as Void {
    var timer = enregistreur.timer;
    var menu = new WatchUi.Menu2({:title => avantDepart ? Rez.Strings.TitreSeance : Rez.Strings.TitreTimer});
    var c = avantDepart ? null : timer.courant();
    if (c != null && c.actif()) {
        var enPause = c.etat == TIMER_PAUSE;
        menu.addItem(new WatchUi.MenuItem(enPause ? Rez.Strings.TimerReprendre : Rez.Strings.TimerPause, null, enPause ? CMD_REPRENDRE : CMD_PAUSE, null));
        menu.addItem(new WatchUi.MenuItem(Rez.Strings.TimerPasser, null, CMD_PASSER, null));
        menu.addItem(new WatchUi.MenuItem(Rez.Strings.TimerArreter, null, CMD_ARRETER, null));
    } else {
        for (var i = 0; i < timer.seances.size(); i++) {
            var seance = timer.seances[i];
            menu.addItem(new WatchUi.MenuItem(seance.nom, formaterReste(dureeSeance(seance.blocs) - TIMER_DEPART_MS), seance, null));
        }
        if (avantDepart) {
            menu.addItem(new WatchUi.MenuItem(Rez.Strings.SansTimer, null, :sans, null));
        }
    }
    WatchUi.pushView(menu, new MenuTimerBoutons(enregistreur, avantDepart), WatchUi.SLIDE_UP);
}

class MenuTimerBoutons extends WatchUi.Menu2InputDelegate {

    hidden var _enregistreur as Enregistreur;
    hidden var _avantDepart as Boolean;

    function initialize(enregistreur as Enregistreur, avantDepart as Boolean) {
        Menu2InputDelegate.initialize();
        _enregistreur = enregistreur;
        _avantDepart = avantDepart;
    }

    function onSelect(choix as WatchUi.MenuItem) as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        choisirDansMenuTimer(_enregistreur, choix.getId() as Object, _avantDepart);
    }
}

// Un choix du menu du timer, le menu déjà refermé : une séance, une commande, ou « sans timer ».
function choisirDansMenuTimer(enregistreur as Enregistreur, id as Object, avantDepart as Boolean) as Void {
    var timer = enregistreur.timer;
    if (avantDepart) {
        timer.choisie = id instanceof Seance ? id : null;
    } else if (id instanceof Seance) {
        timer.lancer(id);
        montrerLeTimer();
    } else {
        timer.commander(id as CommandeTimer);
        montrerLeTimer();
    }
    WatchUi.requestUpdate();
}
