import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;

// Envoi de la fréquence cardiaque au téléphone, en direct, tant que l'application est ouverte (« Prêt » et session). La
// montre coupe sa propre diffusion cardiaque dès qu'une application Connect IQ s'ouvre, et aucune application ne peut
// s'annoncer comme une ceinture : la mesure part donc par message (Communications.transmit), que Garmin Connect remet à
// Tracker sur le téléphone (WatchLink.java). Le fichier de la montre garde de toute façon toute la fréquence.
//
// Message : { "t" => "fc", "b" => battements par minute, "s" => date de la mesure, en secondes depuis 1970 }. Un seul
// message en route à la fois : le suivant part quand la montre a rendu compte du précédent, au plus un par seconde.

// Attente après un envoi en échec (téléphone hors de portée, Garmin Connect fermé), en secondes.
const ENVOI_FC_REPOS_S = 10;
// Un envoi dont la montre ne rend jamais compte est tenu pour perdu après ce délai, en secondes.
const ENVOI_FC_PERDU_S = 20;

// Quand envoyer : calcul pur, dates en secondes.
class CadenceEnvoi {

    hidden var _departS as Number or Null = null;
    hidden var _reposJusquA as Number = 0;

    function initialize() {
    }

    // Vrai si un message peut partir maintenant : aucun en route (ou perdu), et pas de repos après un échec.
    function peutPartir(maintenantS as Number) as Boolean {
        var depart = _departS;
        if (depart != null && maintenantS - depart < ENVOI_FC_PERDU_S && maintenantS >= depart) {
            return false;
        }
        // Une horloge reculée (heure d'hiver, GPS) ne prolonge pas le repos.
        return maintenantS >= _reposJusquA || _reposJusquA - maintenantS > ENVOI_FC_REPOS_S;
    }

    function parti(maintenantS as Number) as Void {
        _departS = maintenantS;
    }

    function rendu(reussi as Boolean, maintenantS as Number) as Void {
        _departS = null;
        _reposJusquA = reussi ? 0 : maintenantS + ENVOI_FC_REPOS_S;
    }
}

class EnvoiFc extends Communications.ConnectionListener {

    hidden var _cadence as CadenceEnvoi = new CadenceEnvoi();

    function initialize() {
        Communications.ConnectionListener.initialize();
    }

    // Une mesure, à chaque seconde ; absente, téléphone déconnecté ou message en route : rien.
    function envoyer(bpm as Number or Null) as Void {
        if (bpm == null || bpm <= 0 || !(Communications has :transmit) || !System.getDeviceSettings().phoneConnected) {
            return;
        }
        var maintenant = Time.now().value();
        if (!_cadence.peutPartir(maintenant)) {
            return;
        }
        _cadence.parti(maintenant);
        try {
            Communications.transmit({ "t" => "fc", "b" => bpm, "s" => maintenant }, null, self);
        } catch (erreur) {
            _cadence.rendu(false, maintenant);
        }
    }

    function onComplete() as Void {
        _cadence.rendu(true, Time.now().value());
    }

    function onError() as Void {
        _cadence.rendu(false, Time.now().value());
    }
}
