import Toybox.Lang;

// Le haut droit en session : un premier appui ouvre un choix où rien n'est encore arrêté, un second y répond. Le même pour
// tous les sports et tous les écrans (éléments 353 et 385). Pendant un timer, l'écran de choix (EcranPause.mc) reste ouvert
// tant qu'on n'a pas choisi ; sans timer, une question à la place de la vitesse (EcranDonnees.dessinerPauseDemandee) se
// referme seule, sans rien changer, et un appui involontaire ne coûte plus rien.

// Durée du choix sans timer, en millisecondes : il masque la vitesse, il ne peut donc pas rester ouvert.
const CHOIX_PAUSE_MS = 4000;
// Sans timer, un appui si près du précédent ne confirme rien : rebond du bouton, ou bouton heurté en rafale (ms).
const REBOND_MS = 300;

// Ce que fait un appui sur le haut droit ; le seul endroit qui en décide. Démarrer, ou reprendre sans timer, tout de suite
// (:direct) ; avec un timer, tout reprendre si quelque chose est en pause (:reprendre). Sinon ouvrir le choix (:choisir), où
// un second appui met le timer seul en pause (:pauseTimer) ou, sans timer, la session (:confirmer).
// perdu : la montre n'enregistre pas une session en cours (Surveillance) ; sans timer, un appui la relance, tout de suite
// (:relancer) ; avec un timer, l'écran de choix a déjà « enregistrer ici ».
function actionHautDroit(timerActif as Boolean, enPause as Boolean, choixOuvert as Boolean, enCours as Boolean, perdu as Boolean) as Symbol {
    if (!timerActif && !enCours) {
        return :direct;
    }
    if (!timerActif && perdu) {
        return :relancer;
    }
    if (timerActif && enPause) {
        return :reprendre;
    }
    if (!choixOuvert) {
        return :choisir;
    }
    return timerActif ? :pauseTimer : :confirmer;
}

// Le choix ouvert ou non, tenu par la vue. Calcul pur : l'instant vient d'elle (System.getTimer(), en ms ; pas l'heure, à la
// seconde et corrigée par le GPS).
class ChoixPause {

    // Instant de l'ouverture, null si le choix est fermé ; celui du dernier appui ; et si un timer courait à l'ouverture.
    hidden var _ouvertMs as Number or Null = null;
    hidden var _appuiMs as Number = 0;
    hidden var _avecTimer as Boolean = false;

    function initialize() {
    }

    function ouvrir(ms as Number, avecTimer as Boolean) as Void {
        _ouvertMs = ms;
        _appuiMs = ms;
        _avecTimer = avecTimer;
    }

    function fermer() as Void {
        _ouvertMs = null;
    }

    // Vrai si le choix est ouvert. Il se ferme quand le timer finit ou part, son sens n'étant plus le même, et sans timer
    // une fois CHOIX_PAUSE_MS écoulées.
    function ouvert(ms as Number, avecTimer as Boolean) as Boolean {
        var debut = _ouvertMs;
        if (debut == null) {
            return false;
        }
        if (avecTimer != _avecTimer || (!avecTimer && !moinsDe(debut, ms, CHOIX_PAUSE_MS))) {
            fermer();
            return false;
        }
        return true;
    }

    // Le second appui sans timer : vrai s'il confirme, faux s'il suit de trop près le précédent, même déjà ignoré ; il ne
    // prolonge alors pas l'attente.
    function confirmer(ms as Number) as Boolean {
        var rebond = moinsDe(_appuiMs, ms, REBOND_MS);
        _appuiMs = ms;
        return !rebond;
    }

    // Vrai si debut date de moins de dureeMs ; une horloge qui recule (le compteur de la montre a fait son tour) vaut passé.
    hidden function moinsDe(debut as Number, ms as Number, dureeMs as Number) as Boolean {
        var ecart = ms - debut;
        return ecart >= 0 && ecart < dureeMs;
    }
}
