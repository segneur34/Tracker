import Toybox.Lang;

// La vitesse sur l'écran « Timer » (élément 355, proposition A acceptée le 26/12) : la moyenne de la répétition finie, et ce
// que l'écran met au milieu. Calculs purs, en SI.

// Part du travail que le GPS doit avoir couverte pour qu'on en dise la moyenne.
const REPETITION_PART_MIN = 0.5f;
// Écart admis entre l'avance du timer et celle du compteur de la montre pendant un pas, en millisecondes : au-delà, une
// pause ou un « Passer » y est tombé.
const REPETITION_ECART_MAX_MS = 100;
// Le numéro du nom « Récupération » d'un bloc libre (INTERVAL_FREE_LABELS du téléphone).
const LIBRE_RECUPERATION = 1;

// La distance et la durée du dernier travail, nourries à chaque position. Un pas à cheval sur un changement de phase est
// partagé au prorata ; un pas pendant lequel le timer n'a pas avancé comme l'horloge (pause, « Passer ») est écarté, de même
// qu'un trou de la trace. Aucun pas n'est supposé d'une seconde : un pas peut couvrir plusieurs phases.
class VitesseRepetition {

    // Le travail suivi : son timer et son début en temps de séance.
    hidden var _departMs as Long = 0l;
    hidden var _debutMs as Number = -1;
    hidden var _distanceM as Float = 0.0f;
    hidden var _couvertMs as Float = 0.0f;
    // La position d'avant : sa date (s), le temps de séance et le compteur de la montre à sa réception ; null, pas de pas.
    hidden var _avant as [Number, Number, Number] or Null = null;

    function initialize() {
    }

    // Le prochain pas ne compte pas : la session est mise en pause, ou reprend.
    function couper() as Void {
        _avant = null;
    }

    // Une position à dateS, pasM mètres après la précédente, reçue à compteurMs du compteur de la montre ; c : le timer,
    // calculé à cet instant.
    function ajouter(c as CourseTimer, dateS as Number, compteurMs as Number, pasM as Float) as Void {
        if (c.departMs != _departMs) {
            _departMs = c.departMs;
            _debutMs = -1;
            _avant = null;
        }
        var avant = _avant;
        if (avant != null && dateS <= avant[0]) {
            return;
        }
        _avant = [dateS, c.ecouleMs, compteurMs];
        if (avant == null || dateS - avant[0] > TROU_MAX_S) {
            return;
        }
        var avance = c.ecouleMs - avant[1];
        var ecart = avance - (compteurMs - avant[2]);
        if (avance < 0 || ecart > REPETITION_ECART_MAX_MS || ecart < -REPETITION_ECART_MAX_MS) {
            return;
        }
        // Plusieurs positions livrées d'un coup : tout le pas est à la phase du moment.
        if (avance == 0) {
            partager(phaseA(c.blocs, c.ecouleMs), 1.0f, dateS - avant[0], pasM);
            return;
        }
        var t = avant[1];
        while (t < c.ecouleMs) {
            var phase = phaseA(c.blocs, t);
            if (phase == null) {
                return;
            }
            var fin = phase.finMs < c.ecouleMs ? phase.finMs : c.ecouleMs;
            partager(phase, (fin - t).toFloat() / avance, dateS - avant[0], pasM);
            t = fin;
        }
    }

    // La part d'un pas de dureeS secondes qui tombe dans une phase ; seul un travail compte.
    hidden function partager(phase as PhaseTimer or Null, part as Float, dureeS as Number, pasM as Float) as Void {
        if (phase == null || phase.sorte != PHASE_TRAVAIL) {
            return;
        }
        if (phase.debutMs != _debutMs) {
            _debutMs = phase.debutMs;
            _distanceM = 0.0f;
            _couvertMs = 0.0f;
        }
        _distanceM += pasM * part;
        _couvertMs += dureeS * 1000 * part;
    }

    // La vitesse moyenne du dernier travail fini de ce timer, en m/s ; null sans travail fini, ou quand le GPS en a couvert
    // moins que partMin.
    function moyenne(c as CourseTimer, partMin as Float) as Float or Null {
        var travail = dernierTravail(c.blocs, c.ecouleMs);
        if (travail == null || c.departMs != _departMs || travail.debutMs != _debutMs || _couvertMs <= 0.0f || _couvertMs < c.travailFaitMs(travail) * partMin) {
            return null;
        }
        return _distanceM * 1000.0f / _couvertMs;
    }
}

// Ce que « Timer » met au milieu, le timer en cours dans cette phase : le temps restant (:temps), la vitesse du moment
// (:vitesse) ou la moyenne de la répétition finie (:moyenne). La vitesse demande une session qui enregistre et des positions :
// sans GPS (salle), en pause, au départ, et pour une séance « Timer » du téléphone, l'écran reste celui du temps.
function milieuDuTimer(c as CourseTimer, phase as PhaseTimer, etat as EtatSession, positions as Boolean) as Symbol {
    if (!positions || etat != EN_COURS || !c.auJournal || c.etat != TIMER_COURT || phase.sorte == PHASE_DEPART) {
        return :temps;
    }
    var recupere = phase.sorte == PHASE_REPOS || (phase.sorte == PHASE_LIBRE && phase.libre == LIBRE_RECUPERATION);
    return recupere && dernierTravail(c.blocs, c.ecouleMs) != null ? :moyenne : :vitesse;
}
