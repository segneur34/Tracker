import Toybox.Lang;

// Une sortie enregistrée des deux côtés, sans timer (élément 377) : lancée sur la montre ou au téléphone, elle part aussi de
// l'autre côté, et ses pauses se partagent. Calcul pur : l'heure (Horloge, en ms depuis 1970), le compteur de la montre
// (System.getTimer(), en ms) et la seconde du moment viennent d'Enregistreur et de Liaison, qui envoie et reçoit les messages.
//
// Une sortie se reconnaît à l'instant de son départ. Deux départs voisins sont la même sortie, sous le plus ancien des deux.
// Pendant un timer, rien de tout cela ne sert : le timer relie déjà les deux appareils (SuiviTimer).

// Un message plus vieux ne vaut plus rien : Garmin rend à l'ouverture ceux restés en attente, et la sortie du matin
// repartirait l'après-midi (ms).
const MESSAGE_FRAIS_MS = 60000;
// Deux départs à moins de cet écart, ou une session partie depuis moins longtemps, sont la même sortie (ms).
const DEPARTS_PROCHES_MS = 120000;
// Sans un mot du téléphone sur une sortie, on cesse d'en parler après ce délai : il est absent, ou d'une version d'avant (s).
const DEPART_SANS_REPONSE_S = 600;
// Répétition d'une sortie que le téléphone ne connaît pas encore : d'abord vite, puis lentement (s).
const DEPART_REDIT_S = 4;
const DEPART_REDIT_LENT_S = 30;
const DEPART_ESSAIS_VITE = 10;
// Temps laissé au téléphone, qui prépare son départ, avant de dire qu'il n'enregistre pas (ms).
const TELEPHONE_PREPARE_MS = 12000;
// Durée de ce que l'écran dit du téléphone, à la place de la vitesse (ms).
const BANDEAU_TELEPHONE_MS = 8000;

class Depart {

    // Le départ de la sortie en cours, ou de la dernière ; null avant la première.
    var departMs as Long or Null = null;
    // La dernière pause ou reprise faite à la main d'un côté ou de l'autre, [CMD_PAUSE ou CMD_REPRENDRE, ms depuis le
    // départ], vide sans aucune ; comme CourseTimer.pauseEnr.
    var pause as Array<Number> = [] as Array<Number>;
    // L'enregistrement du téléphone, à son dernier message.
    var telephone as Number = ENR_AUCUN;
    // Vrai tant que le téléphone ne connaît pas l'état d'ici, ou qu'il attend d'être ouvert : il lui faut alors un message
    // récent pour partir.
    var aDire as Boolean = false;
    // La fin de la dernière session finie exprès, gardée d'une ouverture à l'autre (Enregistreur) ; null s'il n'y en a pas eu.
    var finMs as Long or Null = null;

    // Vrai quand le téléphone attend que Tracker y soit ouvert pour enregistrer.
    hidden var _aOuvrir as Boolean = false;
    // Vrai dès que le téléphone a dit un mot de la sortie : sa version connaît ces messages.
    hidden var _repondu as Boolean = false;
    // Envois depuis le dernier changement d'ici, le dernier, et le premier de tous (s).
    hidden var _dits as Number = 0;
    hidden var _ditS as Number = 0;
    hidden var _premierS as Number or Null = null;
    // Depuis quand le téléphone se dit sans enregistrement, tant que l'écran ne l'a pas dit (compteur) ; null sinon.
    hidden var _absentMs as Number or Null = null;
    hidden var _absentDit as Boolean = false;
    // Ce que l'écran dit du téléphone (:absent ou :ouvrir), et depuis quand (compteur).
    hidden var _bandeau as Symbol or Null = null;
    hidden var _bandeauMs as Number = 0;

    function initialize() {
    }

    // Une session part ici : une sortie neuve, à dire.
    function ouvrir(ms as Long) as Void {
        departMs = ms;
        pause = [] as Array<Number>;
        telephone = ENR_AUCUN;
        _aOuvrir = false;
        _repondu = false;
        _premierS = null;
        _absentMs = null;
        _absentDit = false;
        _bandeau = null;
        redire();
    }

    // La session d'ici est partie à la suite de celle du téléphone : c'est sa sortie. Reste à lui dire qu'elle est partie.
    function suivre(ms as Long, derniere as Array<Number>) as Void {
        ouvrir(ms);
        pause = derniere;
        telephone = ENR_COURS;
        _repondu = true;
    }

    // La session finit exprès : aucun départ plus ancien ne la relancera. dire : faux si un timer la reliait au téléphone.
    function finir(ms as Long, dire as Boolean) as Void {
        finMs = ms;
        redire();
        aDire = dire;
    }

    // Vrai si un départ du téléphone peut en faire partir une ici. Une fin gardée plus tard que maintenant vient d'une montre
    // qui n'était pas à l'heure : elle ne compte pas, elle bloquerait tout jusqu'à cette date.
    function peutPartir(ms as Long, maintenant as Long) as Boolean {
        var fin = finMs;
        return fin == null || ms > fin || fin - maintenant > MESSAGE_FRAIS_MS;
    }

    // Vrai si la sortie que dit le téléphone, sa session partie à ms, est celle d'ici ; elle prend alors le plus ancien des
    // deux départs. Sinon chacune vit seule.
    function lier(ms as Long, phase as Number, maintenant as Long) as Boolean {
        var ici = departMs;
        if (ici == null) {
            return false;
        }
        if (ms == ici) {
            return true;
        }
        var jeune = maintenant - DEPARTS_PROCHES_MS;
        if (phase == ENR_AUCUN || !((ms - ici).abs() < DEPARTS_PROCHES_MS || ms > jeune || ici > jeune)) {
            return false;
        }
        if (ms < ici) {
            pause = decalerPause(pause, ici - ms);
            departMs = ms;
        }
        return true;
    }

    // Une pause ou une reprise faite ici, à dire au téléphone ; rien sans sortie.
    function noterPause(commande as CommandeTimer, maintenant as Long) as Void {
        var ici = departMs;
        if (ici != null) {
            pause = pauseApres(pause, commande, msDepuis(ici, maintenant));
            // Le téléphone ne part pas sur une session en pause : il va répondre à la suite.
            _absentMs = null;
            redire();
        }
    }

    // Celle que dit le téléphone, comptée depuis le départ qu'il connaît ; vrai si elle est plus récente que celle d'ici.
    function recevoirPause(recue as Array<Number>, ms as Long) as Boolean {
        var ici = departMs;
        if (ici == null) {
            return false;
        }
        var neuve = decalerPause(recue, ms - ici);
        if (!pausePlusRecente(neuve, pause)) {
            return false;
        }
        pause = neuve;
        return true;
    }

    // Le téléphone vient de dire le départ et la pause qu'il connaît. Vrai si ce sont ceux d'ici : plus rien à lui apprendre,
    // sauf s'il attend Tracker ouvert ; l'état d'ici se redit alors, sans hâte. Faux : aDire ne change pas.
    function entendre(ms as Long, connue as Array<Number>) as Boolean {
        var ici = departMs;
        _repondu = true;
        if (ici == null || ms != ici || pausePlusRecente(pause, connue)) {
            return false;
        }
        aDire = _aOuvrir;
        return true;
    }

    // L'enregistrement du téléphone (phase), et s'il attend Tracker ouvert (aOuvrir). ms : compteur de la montre. Vrai si
    // l'écran a quelque chose de neuf à en dire, à sentir au poignet.
    function noterTelephone(phase as Number, aOuvrir as Boolean, ms as Number) as Boolean {
        var avant = telephone;
        var attendait = _aOuvrir;
        telephone = phase;
        _aOuvrir = aOuvrir && phase == ENR_AUCUN;
        if (phase != ENR_AUCUN) {
            _absentMs = null;
            _absentDit = false;
            _bandeau = null;
            return false;
        }
        if (_aOuvrir) {
            _absentMs = null;
            if (attendait) {
                return false;
            }
            annoncer(:ouvrir, ms);
            return true;
        }
        if (avant != ENR_AUCUN) {
            // Il enregistrait : sa fin est sûre.
            _absentMs = null;
            _absentDit = true;
            annoncer(:absent, ms);
            return true;
        }
        if (!_absentDit && _absentMs == null) {
            _absentMs = ms;
        }
        return false;
    }

    // Chaque seconde : vrai quand le téléphone, qui n'a jamais enregistré, a eu le temps de partir et ne l'a pas fait.
    function attendreTelephone(ms as Number) as Boolean {
        var depuis = _absentMs;
        if (depuis == null) {
            return false;
        }
        // Le compteur de la montre a fait son tour : l'attente repart.
        if (ms < depuis) {
            _absentMs = ms;
            return false;
        }
        if (ms - depuis < TELEPHONE_PREPARE_MS) {
            return false;
        }
        _absentMs = null;
        _absentDit = true;
        annoncer(:absent, ms);
        return true;
    }

    // Ce que l'écran doit dire du téléphone en ce moment, ou null.
    function bandeau(ms as Number) as Symbol or Null {
        if (_bandeau != null && (ms < _bandeauMs || ms - _bandeauMs >= BANDEAU_TELEPHONE_MS)) {
            _bandeau = null;
        }
        return _bandeau;
    }

    function annoncer(quoi as Symbol, ms as Number) as Void {
        _bandeau = quoi;
        _bandeauMs = ms;
    }

    // --- Quand le dire. ---

    // L'état d'ici a changé : à dire sans attendre.
    function redire() as Void {
        aDire = true;
        _dits = 0;
    }

    // Vrai si un message est dû à cette seconde.
    function envoiDu(s as Number) as Boolean {
        var premier = _premierS;
        if (!aDire || (!_repondu && premier != null && s - premier > DEPART_SANS_REPONSE_S)) {
            return false;
        }
        // Une heure corrigée en arrière ne bloque rien.
        return _dits == 0 || s < _ditS || s - _ditS >= (_dits < DEPART_ESSAIS_VITE ? DEPART_REDIT_S : DEPART_REDIT_LENT_S);
    }

    function dit(s as Number) as Void {
        _dits += 1;
        _ditS = s;
        if (_premierS == null) {
            _premierS = s;
        }
    }
}

// Vrai si un message parti à envoiMs vaut encore ; un envoi daté de plus tard qu'ici n'est cru qu'à la même tolérance.
function messageFrais(envoiMs as Long, maintenant as Long) as Boolean {
    return (maintenant - envoiMs).abs() <= MESSAGE_FRAIS_MS;
}

// Les millisecondes écoulées depuis un départ, bornées à ce qu'un message peut porter (lirePause).
function msDepuis(departMs as Long, ms as Long) as Number {
    var ecart = ms - departMs;
    return ecart < 0 ? 0 : (ecart > 0x7FFFFFFE ? 0x7FFFFFFE : ecart.toNumber());
}

// La même pause, comptée depuis un départ plus ancien de ms (plus récent si ms est négatif).
function decalerPause(pause as Array<Number>, ms as Long) as Array<Number> {
    return pause.size() == 2 ? [pause[0], msDepuis(0l, ms + pause[1])] as Array<Number> : pause;
}
