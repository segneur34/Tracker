import Toybox.Application;
import Toybox.Attention;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// Clés des séances de fractionné et des timers (muscu) reçus du téléphone, dans la mémoire de l'application.
const CLE_SEANCES = "seancesRecues";
const CLE_TIMERS = "timersRecus";
// Clé du dernier timer fini avec sa session : [secondes, millisecondes] de son départ, instant de la fin.
const CLE_TIMER_CLOS = "timerClos";
// Séances gardées, au plus, et de même les timers : autant qu'au téléphone (MAX_INTERVAL_PRESETS).
const SEANCES_MAX = 30;
// Vibrations du timer, en millisecondes : les dernières secondes d'une phase, le changement de phase.
const VIBRATION_COURTE_MS = 100;
const VIBRATION_PHASE_MS = 600;

// Une séance gardée du téléphone : son nom et ses blocs (Minuteur.mc). muscu : un timer de la page « Timer », qui se lance
// sans rien enregistrer, ni ici ni au téléphone.
class Seance {
    var nom as String;
    var blocs as Array<Array<Number>>;
    var muscu as Boolean;

    function initialize(nom as String, blocs as Array<Array<Number>>, muscu as Boolean) {
        self.nom = nom;
        self.blocs = blocs;
        self.muscu = muscu;
    }
}

// Les séances d'un message ou de la mémoire ; ce qui n'est pas valable est sauté.
function lireSeances(valeur as Object or Null, muscu as Boolean) as Array<Seance> {
    var lues = [] as Array<Seance>;
    if (!(valeur instanceof Lang.Array)) {
        return lues;
    }
    for (var i = 0; i < valeur.size() && lues.size() < SEANCES_MAX; i++) {
        var seance = valeur[i] as Object or Null;
        if (seance instanceof Lang.Array && seance.size() == 2 && seance[0] instanceof Lang.String) {
            var blocs = lireBlocs(seance[1] as Object or Null);
            if (blocs != null) {
                lues.add(new Seance(seance[0] as String, blocs, muscu));
            }
        }
    }
    return lues;
}

// Le timer de l'application : les séances et les timers reçus, la séance choisie pour la session à venir, le timer lancé
// et ses vibrations. Le même timer court au téléphone : tout changement fait ici est à dire (aDire), et ce qu'il envoie se
// reçoit par recevoir ; les messages eux-mêmes sont à Liaison.
class SuiviTimer {

    var seances as Array<Seance> = [] as Array<Seance>;
    // Les timers de la page « Timer » du téléphone (muscu), à part (élément 364).
    var timers as Array<Seance> = [] as Array<Seance>;
    // La séance qui partira avec la session ; null : aucune.
    var choisie as Seance or Null = null;
    // Le timer lancé, gardé une fois fini ou arrêté ; null avant le premier.
    var course as CourseTimer or Null = null;
    var horloge as Horloge = new Horloge();
    // Vrai tant que le téléphone n'a pas dit connaître l'état d'ici.
    var aDire as Boolean = false;
    // L'enregistrement du téléphone, au dernier message.
    var telephone as Number = ENR_AUCUN;
    // Vrai quand le journal du fichier de la session (JournalTimers.mc) ne dit plus tout : un timer ou une commande de plus.
    var journalAEcrire as Boolean = false;

    // Les timers de la session en cours que d'autres ont remplacés, du plus ancien au plus récent ; null hors session.
    hidden var _faits as Array<CourseTimer> or Null = null;
    hidden var _minuteur as Timer.Timer or Null = null;
    // Début de la phase au dernier battement, pour en voir le changement ; -1 sans phase.
    hidden var _phaseDebutMs as Number = -1;

    function initialize() {
    }

    // Les séances d'un message ou de la mémoire remplacent celles d'avant ; de même les timers.
    function retenirSeances(valeur as Object or Null) as Void {
        seances = lireSeances(valeur, false);
    }

    function retenirTimers(valeur as Object or Null) as Void {
        timers = lireSeances(valeur, true);
    }

    function relireSeances() as Void {
        if (Application has :Storage) {
            retenirSeances(Application.Storage.getValue(CLE_SEANCES) as Object or Null);
            retenirTimers(Application.Storage.getValue(CLE_TIMERS) as Object or Null);
        }
    }

    // L'instant présent, en millisecondes depuis le départ du timer.
    hidden function instant(c as CourseTimer) as Number {
        var ms = horloge.maintenant(System.getTimer()) - c.departMs;
        return ms < 0 ? 0 : (ms > 0x7FFFFFFF ? 0x7FFFFFFF : ms.toNumber());
    }

    // Le timer lancé, à jour ; null sans timer.
    function courant() as CourseTimer or Null {
        var c = course;
        if (c != null) {
            c.calculer(instant(c));
        }
        return c;
    }

    // Vrai tant qu'un timer court ou attend en pause.
    function actif() as Boolean {
        var c = courant();
        return c != null && c.actif();
    }

    // Une session part : son journal repart de zéro. Le timer qui court déjà en est, pas celui qui est déjà fini.
    function commencerSession() as Void {
        _faits = [] as Array<CourseTimer>;
        var c = courant();
        if (c != null && !c.actif()) {
            c.auJournal = false;
        }
        journalAEcrire = true;
    }

    // Les timers de la session, du plus ancien au plus récent, chacun avec son départ à l'heure de la montre.
    function pourLeJournal() as Array<CourseTimer> {
        var courses = [] as Array<CourseTimer>;
        var faits = _faits;
        if (faits != null) {
            courses.addAll(faits);
        }
        var c = course;
        if (c != null && c.auJournal) {
            c.departMontreMs = horloge.aLaMontre(c.departMs);
            courses.add(c);
        }
        return courses;
    }

    // Un timer prend la place de celui d'ici, qui s'arrête là pour le journal ; son départ à l'heure de la montre est figé,
    // l'écart avec celle du téléphone pouvant changer ensuite.
    hidden function remplacer(neuf as CourseTimer) as Void {
        var c = course;
        var faits = _faits;
        if (c != null && c.auJournal && faits != null) {
            var ms = neuf.departMs - c.departMs;
            c.commander(CMD_ARRETER, ms < 0 ? 0 : (ms > 0x7FFFFFFF ? 0x7FFFFFFF : ms.toNumber()));
            c.departMontreMs = horloge.aLaMontre(c.departMs);
            faits.add(c);
        }
        course = neuf;
        journalAEcrire = true;
    }

    // Lance une séance tout de suite ; un timer en cours est remplacé.
    function lancer(seance as Seance) as Void {
        var neuf = new CourseTimer(horloge.maintenant(System.getTimer()), seance.nom, seance.blocs);
        if (seance.muscu) {
            neuf.marquerMuscu();
        }
        remplacer(neuf);
        // Ce que faisait le téléphone pendant le timer d'avant ne vaut plus : il le redira pour celui-ci.
        telephone = ENR_AUCUN;
        aDire = true;
        reprendreLeBattement();
    }

    // Pause, reprise, passer, arrêter ; vrai si la commande avait un sens.
    function commander(commande as CommandeTimer) as Boolean {
        var c = course;
        if (c == null || !c.commander(commande, instant(c))) {
            return false;
        }
        aDire = true;
        journalAEcrire = true;
        if (commande == CMD_PASSER) {
            vibrer(VIBRATION_PHASE_MS);
        }
        reprendreLeBattement();
        return true;
    }

    // Une pause (CMD_PAUSE) ou une reprise (CMD_REPRENDRE) de l'enregistrement faite ici, à dire au téléphone ; rien sans
    // timer, qui seul relie les deux appareils.
    function noterPause(commande as CommandeTimer) as Void {
        var c = course;
        if (c != null) {
            c.noterPause(commande, instant(c));
            aDire = true;
        }
    }

    // Vrai quand l'enregistrement devrait être en pause des deux côtés depuis plus de delaiMs et que le téléphone dit
    // encore enregistrer (hors de portée, ou d'une version qui ne connaît pas cette pause).
    function telephoneEnregistreEncore(delaiMs as Number) as Boolean {
        var c = course;
        return c != null && pauseSansReponse() && instant(c) - c.pauseEnr[1] > delaiMs;
    }

    // Vrai si une pause de l'enregistrement est demandée et que le téléphone se dit toujours en cours.
    function pauseSansReponse() as Boolean {
        var c = course;
        return c != null && telephone == ENR_COURS && c.pauseEnr.size() == 2 && c.pauseEnr[0] == CMD_PAUSE;
    }

    // Le timer du téléphone : le même qu'ici, ses commandes s'ajoutent ; un plus récent, il prend la place, s'il court
    // encore. pause : la dernière pause d'enregistrement qu'il connaît, null s'il ne les partage pas ; elle n'est
    // que comparée ici, Liaison la prend et la suit. Vrai si un timer neuf est pris.
    function recevoir(departMs as Long, nom as String, blocs as Array<Array<Number>>, commandes as Array<Number>, pause as Array<Number> or Null) as Boolean {
        var c = course;
        if (c != null && c.departMs == departMs) {
            // Le téléphone connaît tout ce qu'on sait ici : plus rien à dire.
            var chezLui = new CourseTimer(departMs, nom, blocs);
            chezLui.fusionner(commandes);
            if (!chezLui.fusionner(c.commandes) && (pause == null || !pausePlusRecente(c.pauseEnr, pause))) {
                aDire = false;
            }
            if (c.fusionner(commandes)) {
                journalAEcrire = true;
                reprendreLeBattement();
            }
            return false;
        }
        if (c != null && departMs < c.departMs) {
            return false;
        }
        var neuf = new CourseTimer(departMs, nom, blocs);
        neuf.fusionner(commandes);
        neuf.calculer(instant(neuf));
        if (!neuf.actif()) {
            return false;
        }
        remplacer(neuf);
        aDire = false;
        vibrer(VIBRATION_PHASE_MS);
        reprendreLeBattement();
        return true;
    }

    // La session se termine : son timer est clos pour de bon. Gardé en mémoire, l'application se fermant avant d'être sûre
    // que le téléphone l'a su : à la réouverture, il ne relance rien, et la fin lui est redite (Liaison).
    function retenirLaFin() as Void {
        var c = course;
        if (c != null && (Application has :Storage)) {
            Application.Storage.setValue(CLE_TIMER_CLOS, [(c.departMs / 1000).toNumber(), (c.departMs % 1000).toNumber(), instant(c)]);
        }
    }

    // L'instant de la fin gardée pour le timer de ce départ ; null si ce n'est pas lui.
    function finRetenue(departMs as Long) as Number or Null {
        var clos = (Application has :Storage) ? Application.Storage.getValue(CLE_TIMER_CLOS) as Object or Null : null;
        if (!(clos instanceof Lang.Array) || clos.size() != 3 || !entierEntre(clos[2] as Object or Null, 0, 0x7FFFFFFF)) {
            return null;
        }
        var depart = lireInstant(clos.slice(0, 2));
        return depart != null && depart == departMs ? clos[2] as Number : null;
    }

    // Plus de battement : l'application se ferme.
    function taire() as Void {
        var minuteur = _minuteur;
        if (minuteur != null) {
            minuteur.stop();
        }
    }

    // Après un lancement ou une commande : la phase du moment est connue, sans vibration de changement.
    hidden function reprendreLeBattement() as Void {
        var c = courant();
        var phase = c != null && c.actif() ? phaseA(c.blocs, c.ecouleMs) : null;
        _phaseDebutMs = phase != null ? phase.debutMs : -1;
        programmer(c, phase);
        WatchUi.requestUpdate();
    }

    // Le prochain battement, au changement de la seconde montrée ; aucun en pause ni une fois fini.
    hidden function programmer(c as CourseTimer or Null, phase as PhaseTimer or Null) as Void {
        taire();
        if (c == null || phase == null || c.etat != TIMER_COURT) {
            return;
        }
        var attente = (phase.finMs - c.ecouleMs) % 1000;
        var minuteur = _minuteur;
        if (minuteur == null) {
            minuteur = new Timer.Timer();
            _minuteur = minuteur;
        }
        // Un rien après la seconde, jamais avant ; la montre n'accepte pas moins de 50 ms.
        minuteur.start(method(:battre), attente + 50, false);
    }

    // Chaque seconde du décompte : deux vibrations courtes avant la fin d'une phase, une longue à son changement.
    function battre() as Void {
        var c = courant();
        if (c == null) {
            return;
        }
        var phase = c.actif() ? phaseA(c.blocs, c.ecouleMs) : null;
        if (phase == null) {
            if (_phaseDebutMs >= 0 && c.etat == TIMER_FINI) {
                vibrerLaFin();
            }
            _phaseDebutMs = -1;
        } else if (phase.debutMs != _phaseDebutMs) {
            _phaseDebutMs = phase.debutMs;
            vibrer(VIBRATION_PHASE_MS);
        } else {
            var secondes = (phase.finMs - c.ecouleMs + 999) / 1000;
            if (secondes == 1 || secondes == 2) {
                vibrer(VIBRATION_COURTE_MS);
            }
        }
        programmer(c, phase);
        WatchUi.requestUpdate();
    }

    hidden function vibrer(dureeMs as Number) as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(100, dureeMs)]);
        }
    }

    hidden function vibrerLaFin() as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([
                new Attention.VibeProfile(100, VIBRATION_PHASE_MS),
                new Attention.VibeProfile(0, 300),
                new Attention.VibeProfile(100, 2 * VIBRATION_PHASE_MS)
            ]);
        }
    }
}
