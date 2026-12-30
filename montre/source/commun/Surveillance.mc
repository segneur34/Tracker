import Toybox.Lang;

// La montre enregistre-t-elle pour de bon ? (élément 387) Un départ refusé, ou une session que la montre arrête d'elle-même,
// se voit une fois par seconde : la session est relancée toute seule, et si elle ne repart pas, l'écran et le poignet le
// disent. Calcul pur : l'instant (System.getTimer(), en ms) et ce que dit la montre viennent d'Enregistreur.surveiller, qui
// ne le demande que session en cours ; une pause, une fin ou une fermeture oublient tout.

// Délai laissé à la montre après un départ, une reprise ou le début d'une panne, puis entre les premiers essais, en
// millisecondes : elle met parfois quelques secondes à dire qu'elle enregistre (vu au simulateur).
const RELANCE_MS = 5000;
// Le premier essai après un départ ou une reprise que la montre a refusés.
const RELANCE_REFUS_MS = 1000;
// Les premiers essais, à RELANCE_MS l'un de l'autre ; ensuite un toutes les RELANCE_LENTE_MS, sans fin : la cause peut
// disparaître.
const RELANCES_VITE = 3;
const RELANCE_LENTE_MS = 30000;
// L'alerte se redit au poignet aux premiers essais lents, puis reste seulement à l'écran.
const RAPPELS_ALERTE = 3;

class Surveillance {

    // Vrai quand il est sûr que la montre n'enregistre pas : une relance refusée, ou acceptée sans effet.
    var alerte as Boolean = false;
    // Début de l'attente en cours et sa durée ; null quand tout va bien.
    hidden var _depuisMs as Number or Null = null;
    hidden var _attenteMs as Number = RELANCE_MS;
    hidden var _essais as Number = 0;
    hidden var _rappels as Number = 0;
    // Vrai après un départ ou une reprise refusés : leur vibration reste due.
    hidden var _refuse as Boolean = false;

    function initialize() {
    }

    // Pause, fin, fermeture, ou tout va bien.
    function oublier() as Void {
        alerte = false;
        _depuisMs = null;
        _attenteMs = RELANCE_MS;
        _essais = 0;
        _rappels = 0;
        _refuse = false;
    }

    // Un départ ou une reprise ; refuse : la montre a dit non. Une alerte déjà levée le reste alors.
    function repartir(ms as Number, refuse as Boolean) as Void {
        if (!refuse) {
            oublier();
        }
        _refuse = refuse;
        _essais = 0;
        attendre(ms, refuse ? RELANCE_REFUS_MS : RELANCE_MS);
    }

    // Chaque seconde, session en cours ; enregistre : ce que dit la montre. Rend :relancer quand un essai est dû (sa suite se
    // dit par essayer), :retablie quand la montre enregistre enfin après une alerte ou un refus, sinon :rien.
    function voir(ms as Number, enregistre as Boolean) as Symbol {
        if (enregistre) {
            var due = alerte || _refuse;
            oublier();
            return due ? :retablie : :rien;
        }
        var depuis = _depuisMs;
        // La panne commence, ou l'horloge recule (le compteur de la montre a fait son tour) : l'attente part d'ici.
        if (depuis == null || ms < depuis) {
            attendre(ms, _attenteMs);
            return :rien;
        }
        if (ms - depuis < _attenteMs) {
            return :rien;
        }
        _essais += 1;
        attendre(ms, _essais < RELANCES_VITE ? RELANCE_MS : RELANCE_LENTE_MS);
        return :relancer;
    }

    // L'essai vient d'être fait : parti, la réponse de la montre ; enregistre, ce qu'elle dit juste après. Rend :alerter
    // quand le poignet doit le sentir, :retablie, ou :rien. Une première relance acceptée attend l'essai suivant pour
    // alerter : la montre peut être en retard.
    function essayer(ms as Number, parti as Boolean, enregistre as Boolean) as Symbol {
        if (enregistre) {
            return voir(ms, true);
        }
        if (!alerte) {
            if (parti && _essais == 1) {
                return :rien;
            }
            alerte = true;
            return :alerter;
        }
        if (_essais > RELANCES_VITE && _rappels < RAPPELS_ALERTE) {
            _rappels += 1;
            return :alerter;
        }
        return :rien;
    }

    hidden function attendre(ms as Number, dureeMs as Number) as Void {
        _depuisMs = ms;
        _attenteMs = dureeMs;
    }
}
