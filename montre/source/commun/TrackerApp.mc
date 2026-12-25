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
    // Vrai quand une position a demandé un dessin depuis le dernier battement de la seconde.
    hidden var _positionDessinee as Boolean = false;

    hidden var _enregistreur as Enregistreur;
    hidden var _envoiFc as EnvoiFc or Null = null;
    hidden var _minuteur as Timer.Timer or Null = null;
    hidden var _vue as TrackerVue or Null = null;
    hidden var _ouverture as [SaisieDirectionVue, SaisieVentBoutons] or Null = null;
    hidden var _sport as SportBoutons or Null = null;
    // Faux quand la démonstration des constructions de mise au point fournit les mesures à la place de la montre.
    hidden var _mesuresDeLaMontre as Boolean = true;

    function initialize() {
        AppBase.initialize();
        _enregistreur = new Enregistreur();
        if (Toybox has :Communications) {
            _envoiFc = new EnvoiFc();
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

    // La vue principale, une fois montrée.
    function vue() as TrackerVue or Null {
        return _vue;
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

    // Chaque seconde : fréquence cardiaque et durée lues dans l'activité, puis l'écran redessiné si aucune position ne
    // l'a fait depuis le battement précédent.
    function surSeconde() as Void {
        if (_mesuresDeLaMontre && (Toybox has :Activity)) {
            var info = Activity.getActivityInfo();
            if (info != null) {
                _enregistreur.recevoirFc(info.currentHeartRate);
                var envoi = _envoiFc;
                if (envoi != null) {
                    envoi.envoyer(info.currentHeartRate);
                }
                if (_enregistreur.etat != AVANT_DEPART) {
                    _enregistreur.recevoirDuree(info.timerTime);
                }
            }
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
