import Toybox.Lang;

// Le rythme des messages envoyés au téléphone (Liaison.mc) : un seul en route à la fois, le suivant partant quand la
// montre a rendu compte du précédent.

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
