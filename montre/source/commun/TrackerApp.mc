import Toybox.Activity;
import Toybox.Application;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// Point d'entrée de l'application de la montre, nommé par le manifeste (attribut entry). Les signatures de onStart,
// onStop et getInitialView sont celles d'AppBase, recopiées telles quelles : une méthode qui en remplace une autre en
// garde les types.
//
// L'application ouvre le GPS dès son lancement (l'écran d'avant le départ dit s'il est prêt), relit chaque seconde la
// fréquence cardiaque et la durée au chronomètre de l'activité, et redessine l'écran une fois par seconde : à chaque
// position, ou au battement de la seconde quand aucune position ne l'a fait (dessinALaSeconde). « Sport » et la
// boussole de saisie ne sont redessinés ni par l'un ni par l'autre.
class TrackerApp extends Application.AppBase {

    // Période du rafraîchissement de l'écran et de la relecture de l'activité, en millisecondes.
    const PERIODE_MS = 1000;

    // Vrai tant qu'une boussole de saisie (ouverture ou menu) est à l'écran : elle se redessine d'elle-même, à son
    // minuteur (SaisieDirectionVue, qui le pose à onShow et l'ôte à onHide).
    var boussoleMontree as Boolean = false;
    // Vrai tant que la liste des timers (ouvrirMenuDesTimers) est ouverte par-dessus « Sport ».
    var timersMontres as Boolean = false;
    // Vrai quand une position a demandé un dessin depuis le dernier battement de la seconde.
    hidden var _positionDessinee as Boolean = false;

    hidden var _enregistreur as Enregistreur;
    hidden var _liaison as Liaison or Null = null;
    hidden var _minuteur as Timer.Timer or Null = null;
    hidden var _vue as TrackerVue or Null = null;
    hidden var _ouverture as [SaisieDirectionVue, SaisieVentBoutons] or Null = null;
    hidden var _sport as SportBoutons or Null = null;
    // Faux quand la démonstration des constructions de mise au point fournit les mesures à la place de la montre.
    hidden var _mesuresDeLaMontre as Boolean = true;

    function initialize() {
        AppBase.initialize();
        // Les activités et les séances reçues à la dernière liaison ; l'ouverture commence sur celles de la dernière famille.
        relireActivites();
        _enregistreur = new Enregistreur();
        _enregistreur.timer.relireSeances();
        _enregistreur.timer.horloge.lireMontre(Time.now().value(), System.getTimer());
        _enregistreur.ouverture.commencer(_enregistreur);
        if (Toybox has :Communications) {
            _liaison = new Liaison(_enregistreur);
        }
    }

    // Ouverture de l'application, avant la première vue.
    function onStart(state as Dictionary?) as Void {
        if (Toybox has :Position) {
            Position.enableLocationEvents(Position.LOCATION_CONTINUOUS, method(:surPosition));
        }
        var minuteur = new Timer.Timer();
        minuteur.start(method(:surSeconde), PERIODE_MS, true);
        _minuteur = minuteur;
        if (lancerDemonstration(_enregistreur)) {
            _mesuresDeLaMontre = false;
        }
        var liaison = _liaison;
        if (liaison != null && _mesuresDeLaMontre) {
            liaison.ouvrir();
        }
    }

    // Fermeture de l'application : une session commencée est enregistrée, jamais perdue.
    function onStop(state as Dictionary?) as Void {
        var minuteur = _minuteur;
        if (minuteur != null) {
            minuteur.stop();
        }
        if (Toybox has :Position) {
            Position.enableLocationEvents(Position.LOCATION_DISABLE, method(:surPosition));
        }
        _enregistreur.timer.taire();
        _enregistreur.sauverAvantFermeture();
    }

    // Première vue : celle de la phase de l'ouverture, « Sport » au lancement ; la vue principale (« Prêt », puis la
    // session) est faite d'avance.
    function getInitialView() as [Views] or [Views, InputDelegates] {
        var vue = new TrackerVue(_enregistreur);
        _vue = vue;
        return ecranDeLOuverture(vue);
    }

    // Après un choix de l'ouverture (Ouverture, qui décide du parcours) : l'écran de sa nouvelle phase remplace celui
    // montré. Seul « Sport » reste alors à la base de la pile : son bouton du bas à droite quitte l'application.
    function suivreOuverture() as Void {
        var vue = _vue;
        if (vue == null) {
            return;
        }
        var ecran = ecranDeLOuverture(vue);
        var glisse = _enregistreur.ouverture.enArriere ? WatchUi.SLIDE_RIGHT : WatchUi.SLIDE_LEFT;
        WatchUi.switchToView(ecran[0], ecran[1], glisse);
    }

    // L'écran de la phase de l'ouverture et ses boutons : « Sport », la vue principale pour « Prêt », sinon la boussole
    // de la saisie de l'activité (le vent ou les vagues).
    hidden function ecranDeLOuverture(vue as TrackerVue) as [Views, InputDelegates] {
        var phase = _enregistreur.ouverture.phase;
        _ouverture = null;
        _sport = null;
        if (phase == :famille || phase == :activite) {
            var boutons = new SportBoutons(_enregistreur);
            _sport = boutons;
            return [new SportVue(_enregistreur, vue.palette()), boutons];
        }
        if (phase == :pret) {
            return [vue, new TrackerBoutons(_enregistreur, vue)];
        }
        var saisie = nouvelleSaisie(_enregistreur, vue.palette(), true);
        _ouverture = saisie;
        return [saisie[0], saisie[1]];
    }

    // Les boutons de « Sport », tant qu'il est à l'écran ; null ensuite.
    function sport() as SportBoutons or Null {
        return _sport;
    }

    // La boussole de l'ouverture et ses boutons, tant qu'elle est à l'écran ; null ensuite.
    function ouverture() as [SaisieDirectionVue, SaisieVentBoutons] or Null {
        return _ouverture;
    }

    function enregistreur() as Enregistreur {
        return _enregistreur;
    }

    // La vue principale, une fois montrée.
    function vue() as TrackerVue or Null {
        return _vue;
    }

    // La liaison avec le téléphone ; null sur une montre qui n'en a pas, et pendant la démonstration, dont les appuis
    // figeraient le simulateur en envoyant un message.
    function liaison() as Liaison or Null {
        return _mesuresDeLaMontre ? _liaison : null;
    }

    // L'écran « Timer », d'où que l'on soit : le timer vient d'être lancé, ici ou au téléphone. Une session en cours, il
    // attend sous un menu ou une saisie ouverts ; avant le départ, il prend la place de l'écran montré.
    function montrerTimer() as Void {
        quitterLOuverture(:timer);
    }

    // « Général », de même : le téléphone vient de faire partir une session, sans timer.
    function montrerSession() as Void {
        quitterLOuverture(:vitesse);
    }

    // De l'ouverture à la vue principale, sur cet écran.
    hidden function quitterLOuverture(ecran as Symbol) as Void {
        var vue = _vue;
        if (vue == null) {
            return;
        }
        if (timersMontres) {
            // La liste des timers se ferme d'abord, sinon « Sport » resterait dessous.
            timersMontres = false;
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        }
        if (_sport != null || _ouverture != null) {
            _enregistreur.ouverture.phase = :pret;
            _enregistreur.ouverture.enArriere = false;
            suivreOuverture();
        }
        vue.montrer(ecran);
    }

    // Une position du GPS.
    function surPosition(info as Position.Info) as Void {
        if (!_mesuresDeLaMontre) {
            return;
        }
        var qualite = info.accuracy;
        var quand = info.when;
        var lieu = info.position;
        var lat = null as Double or Null;
        var lon = null as Double or Null;
        if (lieu != null) {
            var radians = lieu.toRadians();
            lat = radians[0].toDouble();
            lon = radians[1].toDouble();
        }
        var vitesse = info.speed;
        // Cap du GPS, en radians dans la montre : la route en mouvement, la boussole à l'arrêt sur certains modèles.
        // Il ne sert qu'à défaut de deux positions distinctes (Mesures).
        var cap = info.heading;
        _enregistreur.recevoirPosition(
            quand != null ? quand.value() : Time.now().value(),
            vitesse != null ? vitesse.toFloat() : null,
            lat,
            lon,
            cap != null ? Math.toDegrees(cap).toFloat() : null,
            qualite != null ? qualite : Position.QUALITY_NOT_AVAILABLE
        );
        if (!ecranSansMesures()) {
            WatchUi.requestUpdate();
            _positionDessinee = true;
        }
    }

    // Chaque seconde : fréquence cardiaque et durée lues dans l'activité, l'enregistrement surveillé, puis l'écran redessiné
    // si aucune position ne l'a fait depuis le battement précédent.
    function surSeconde() as Void {
        if (_mesuresDeLaMontre && (Toybox has :Activity)) {
            var info = Activity.getActivityInfo();
            if (info != null) {
                _enregistreur.recevoirFc(info.currentHeartRate);
                if (_enregistreur.etat != AVANT_DEPART) {
                    _enregistreur.recevoirDuree(info.timerTime);
                }
            }
        }
        // En démonstration aussi, dont la session est une vraie.
        _enregistreur.surveiller(System.getTimer());
        _enregistreur.attendreTelephone(System.getTimer());
        _enregistreur.timer.horloge.lireMontre(Time.now().value(), System.getTimer());
        _enregistreur.ecrireJournal();
        var liaison = _liaison;
        if (liaison != null && _mesuresDeLaMontre) {
            liaison.envoyer(_enregistreur.fcBpm);
        }
        releverMemoire();
        if (dessinALaSeconde(ecranSansMesures(), _positionDessinee)) {
            WatchUi.requestUpdate();
        }
        _positionDessinee = false;
    }

    // Vrai quand l'écran montré ne lit aucune mesure : « Sport », qui ne change qu'à ses boutons, ou une boussole de
    // saisie, qui a son minuteur.
    hidden function ecranSansMesures() as Boolean {
        return _sport != null || boussoleMontree;
    }

    // Démonstration des constructions de mise au point (TrackerDemo.mc) ; rien dans celles destinées à la montre.
    (:release)
    hidden function lancerDemonstration(enregistreur as Enregistreur) as Boolean {
        return false;
    }

    (:debug)
    hidden function lancerDemonstration(enregistreur as Enregistreur) as Boolean {
        return Demonstration.lancer(enregistreur);
    }
}

// La liaison de l'application en marche, sinon null (essais).
function liaisonDeLApplication() as Liaison or Null {
    var app = Application.getApp();
    return app instanceof TrackerApp ? app.liaison() : null;
}

// Une commande a changé le timer d'ici : le dire au téléphone sans attendre.
function direLeTimerAuTelephone() as Void {
    var liaison = liaisonDeLApplication();
    if (liaison != null) {
        liaison.direLeTimer();
    }
}

// La session de l'application vient de partir, de se mettre en pause, de reprendre ou de finir, sans timer : de même. Rien pour
// un enregistreur qui n'est pas le sien (essais), ni pour ce que le téléphone sait déjà.
function direLeDepartAuTelephone(enregistreur as Enregistreur) as Void {
    var app = Application.getApp();
    var liaison = liaisonDeLApplication();
    if (liaison != null && app instanceof TrackerApp && app.enregistreur() == enregistreur && enregistreur.depart.aDire && !enregistreur.parLeTimer()) {
        liaison.direLeDepart();
    }
}

// Un choix du menu du timer : son écran, et le téléphone prévenu.
function montrerLeTimer() as Void {
    (Application.getApp() as TrackerApp).montrerTimer();
    direLeTimerAuTelephone();
}

// Vrai quand le battement de la seconde doit demander un dessin : jamais sur un écran qui ne lit aucune mesure, et
// seulement si aucune position n'en a demandé un depuis le battement précédent. Sans positions (GPS absent, perdu, à
// l'intérieur), l'écran vit encore chaque seconde : fréquence cardiaque, durée, « GPS perdu », bandeaux, message de fin.
function dessinALaSeconde(ecranSansMesures as Boolean, positionDessinee as Boolean) as Boolean {
    return !ecranSansMesures && !positionDessinee;
}

// La mémoire employée par l'application, imprimée chaque seconde dans la sortie du simulateur, en octets : gardée par
// « lancer … --memoire » de l'outil (montre.mjs), en mise au point comme dans la construction pour la montre ; partout
// ailleurs, la jumelle vide.
(:memoire)
function releverMemoire() as Void {
    System.println("memoire " + System.getSystemStats().usedMemory);
}

(:sansmemoire)
function releverMemoire() as Void {
}
