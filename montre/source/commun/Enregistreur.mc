import Toybox.Activity;
import Toybox.ActivityRecording;
import Toybox.Application;
import Toybox.Attention;
import Toybox.FitContributor;
import Toybox.Lang;
import Toybox.Position;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// États de l'enregistrement.
enum EtatSession {
    AVANT_DEPART,
    EN_COURS,
    EN_PAUSE
}

// Champ ajouté au résumé de la session : la vraie activité, que Garmin ne connaît pas, par son code (Activite.code,
// table des activités), un entier de 16 bits sans signe ; identifiant du champ propre à l'application.
const CHAMP_ACTIVITE_ID = 0;
// Second champ ajouté au résumé de la session, pour une activité qui saisit une direction : « vent » (d'où vient le
// vent, activité de vent) ou « vagues » (d'où viennent les vagues, activité de vagues), en degrés, la dernière connue à
// l'enregistrement ; DIRECTION_ABSENTE_FIT (la valeur « absente » d'un entier de 16 bits sans signe d'un fichier FIT)
// si elle est inconnue. Chacun son identifiant, jamais réemployé.
const CHAMP_VENT_ID = 1;
const CHAMP_VAGUES_ID = 2;
const DIRECTION_ABSENTE_FIT = 0xFFFF;
// Champ ajouté au résumé de la session pour une activité reçue du téléphone : son identifiant, en texte, pour que Tracker
// la range sous elle. Les n° 3 à 6 sont ceux des mouvements (Mouvements.mc).
const CHAMP_ACTIVITE_TEXTE_ID = 7;
const ACTIVITE_TEXTE_MAX = 40;
// Champ ajouté au résumé de toute session : ses timers de fractionné (JournalTimers.mc), en JOURNAL_MOTS entiers de 16 bits
// sans signe. Avec lui, les champs du résumé font 236 octets au plus sur les 256 que la montre permet.
const CHAMP_TIMERS_ID = 8;
// Clé de la marque posée le temps de demander ce champ à la montre (creerChampTimers) : le nombre de mots demandé.
const CLE_JOURNAL_ESSAI = "journalEssai";
// Clés de la mémoire de l'application où sont gardés le dernier vent et les dernières vagues validés, chacun à part,
// pour pré-remplir la saisie.
const CLE_DERNIER_VENT = "dernierVentDeg";
const CLE_DERNIERES_VAGUES = "dernieresVaguesDeg";
// Clé de la fin de la dernière session finie exprès (Depart.finMs), [secondes, millisecondes] : l'application rouverte, une
// sortie que le téléphone continue ne la relance pas.
const CLE_DERNIERE_FIN = "derniereFin";
// Vibration courte au départ, à la pause, à la reprise et à l'enregistrement : force (%) et durée (ms).
const VIBRATION_FORCE = 50;
const VIBRATION_MS = 200;
// La pause demandée, pas encore faite : deux impulsions brèves, de cette durée comme leur silence (ms).
const VIBRATION_DEMANDE_MS = 80;
// La montre n'enregistre pas : trois longues impulsions à pleine force, de cette durée, et leur silence (ms).
const VIBRATION_ALERTE_MS = 400;
const VIBRATION_ALERTE_SILENCE_MS = 200;
// Durée d'un message bref (session enregistrée ou supprimée), en secondes.
const MESSAGE_S = 4;
// Durée du message d'un enregistrement refusé par la montre, en secondes.
const MESSAGE_ERREUR_S = 10;
// Temps laissé au message de fin avant la fermeture de l'application, en millisecondes.
const FERMETURE_MS = 1500;

// Une ligne dans la sortie du simulateur, dans les constructions de mise au point seulement (suivre l'enregistrement
// d'une session) ; rien dans celle de la montre.
(:debug)
function journalDeMiseAuPoint(texte as String) as Void {
    System.println(texte);
}

(:release)
function journalDeMiseAuPoint(texte as String) as Void {
}

// Vrai quand la démonstration simule un enregistrement refusé par la montre (scénario « refus », la première fois
// seulement : un nouvel essai réussit), dans les constructions de mise au point seulement ; jamais dans celle de la
// montre.
(:debug)
var refusDejaSimule as Boolean = false;

(:debug)
function refusSimule() as Boolean {
    if (scenarioDemo() != :refus || refusDejaSimule) {
        return false;
    }
    refusDejaSimule = true;
    return true;
}

(:release)
function refusSimule() as Boolean {
    return false;
}

// Vrai quand la démonstration simule une montre qui refuse tout départ (scénario « nonenregistre ») ; jamais dans la
// construction de la montre.
(:debug)
function departRefuse() as Boolean {
    return scenarioDemo() == :nonenregistre;
}

(:release)
function departRefuse() as Boolean {
    return false;
}

// L'enregistrement d'une session : l'activité de la montre (fichier Garmin ordinaire), ses mesures (Mesures) et ce
// que l'écran en montre. Positions, fréquence cardiaque et durée lui sont données de l'extérieur (recevoir…), par la
// montre ou par la démonstration des constructions de mise au point.
class Enregistreur {

    var etat as EtatSession = AVANT_DEPART;
    // Les mesures de la session : créées au départ, oubliées à la fin ; null hors session, rien ne les lisant alors.
    var mesures as Mesures or Null = null;
    // Qualité du GPS, Position.QUALITY_* ; la recherche tant qu'aucune position utilisable n'est reçue.
    var qualiteGps as Number = Position.QUALITY_NOT_AVAILABLE;
    // Suivi des positions reçues, pour dire le GPS perdu en session.
    var gps as SuiviGps = new SuiviGps();
    // Mesures des écrans « VMG » et « Pumping » : le vent saisi, et ce qui en est tiré (voileCourante).
    var voile as MesuresVoile = new MesuresVoile();
    // D'où viennent les vagues saisies, en degrés, pour une activité de vagues ; null tant qu'elles sont inconnues.
    var directionVaguesDeg as Number or Null = null;
    // Le champ de la direction saisie (« vent » ou « vagues ») de la session en cours.
    hidden var _champDirection as FitContributor.Field or Null = null;
    hidden var _champActivite as FitContributor.Field or Null = null;
    hidden var _champActiviteTexte as FitContributor.Field or Null = null;
    // Le journal des timers de la session en cours ; null hors session, ou si la montre a refusé le champ.
    hidden var _champTimers as FitContributor.Field or Null = null;
    // Le timer de fractionné, commun avec le téléphone.
    var timer as SuiviTimer = new SuiviTimer();
    // La vitesse moyenne de la répétition, nourrie des positions de la session ; et si elle en a reçu une.
    var repetition as VitesseRepetition = new VitesseRepetition();
    var positionsVues as Boolean = false;
    // Vrai quand la session en cours a couru avec le timer (relierAuTimer).
    hidden var _avecTimer as Boolean = false;
    // La sortie commune avec le téléphone, quand aucun timer ne les relie.
    var depart as Depart = new Depart();
    // Fréquence cardiaque, en battements par minute ; null sans mesure.
    var fcBpm as Number or Null = null;
    // Durée de la session au chronomètre, pauses exclues, en millisecondes ; null avant le départ.
    var dureeMs as Number or Null = null;
    // Message bref à montrer, et date (s) jusqu'à laquelle le montrer.
    var message as String or Null = null;
    hidden var _messageJusquA as Number = 0;
    // Origine des dates données aux mesures, en secondes depuis 1970 : la première date reçue.
    hidden var _origineS as Number or Null = null;
    // Version des entrées de voileCourante, augmentée à chaque changement des mesures, de l'état ou du vent (position
    // ajoutée, départ, pause, reprise, fin, vent saisi ou effacé), et la clé de son dernier calcul : la version, deux
    // fois, plus un si le GPS était perdu (il le devient avec le temps, sans rien recevoir).
    hidden var _versionEntrees as Number = 0;
    hidden var _cleVoile as Number = -1;

    hidden var _session as ActivityRecording.Session or Null = null;
    // Les mouvements du poignet de la session en cours, sur l'eau ; null à terre, hors session ou sans accéléromètre.
    hidden var _mouvements as Mouvements or Null = null;
    // Ce que la montre enregistre pour de bon, regardé chaque seconde (surveiller).
    hidden var _surveillance as Surveillance = new Surveillance();
    // Vrai entre la fin de la session et la fermeture de l'application : l'écran ne montre que le message, les boutons ne
    // font rien, et plus rien ne relance la session.
    var fermeture as Boolean = false;
    hidden var _minuteurFermeture as Timer.Timer or Null = null;
    // Vrai quand la fin de la session ferme l'application ; faux dans les essais, que la fermeture couperait.
    var quitterALaFin as Boolean = true;
    // Le code du choix fait sur « Sport », une famille ou une activité (table des activités, Activites.mc) : au lancement,
    // la famille de la dernière session, la voile sinon.
    var activite as Number = FAMILLE_VOILE;
    // L'activité choisie, faite par activiteCourante : la seule de la table gardée en mémoire.
    hidden var _choisie as Activite or Null = null;
    // Où en est l'ouverture : « Sport », la boussole du vent ou des vagues, puis « Prêt ».
    var ouverture as Ouverture = new Ouverture();

    function initialize() {
        activite = familleDeMemoire(dernierChoix());
        if (Application has :Storage) {
            depart.finMs = lireInstant(Application.Storage.getValue(CLE_DERNIERE_FIN) as Object or Null);
        }
    }

    // Le code de la dernière session partie, gardé dans la mémoire de l'application ; null s'il n'y en a jamais eu. Une
    // activité reçue du téléphone se retrouve par son identifiant, son code dans l'application suivant la liste.
    function dernierChoix() as Number or Null {
        var recu = (Application has :Storage) ? codeDeId(Application.Storage.getValue(CLE_DERNIER_ID) as Object or Null) : null;
        if (recu != null) {
            return recu;
        }
        var valeur = (Application has :Storage) ? Application.Storage.getValue(CLE_DERNIERE_ACTIVITE) : null;
        return valeur instanceof Lang.Number ? valeur : null;
    }

    // Une position de la montre (ou de la démonstration). dateS : date du point, en secondes depuis 1970 ; cap du GPS
    // en degrés, null s'il manque.
    function recevoirPosition(dateS as Number, vitesse as Float or Null, lat as Double or Null, lon as Double or Null, capGps as Float or Null, qualite as Number) as Void {
        qualiteGps = qualite;
        var utilisable = qualite >= Position.QUALITY_POOR;
        gps.recevoir(Time.now().value(), utilisable);
        var m = mesures;
        if (etat == EN_COURS && utilisable && m != null) {
            var avantM = m.distanceM;
            m.ajouterAvecCap(secondesDepuisOrigine(dateS), vitesse, lat, lon, capGps);
            _versionEntrees += 1;
            positionsVues = true;
            var c = timer.courant();
            if (c != null && c.auJournal) {
                repetition.ajouter(c, dateS, System.getTimer(), m.distanceM - avantM);
            }
        }
    }

    // La moyenne de la dernière répétition finie du timer, en m/s ; null si le GPS n'en a pas couvert assez.
    function moyenneDeRepetition(c as CourseTimer) as Float or Null {
        return repetition.moyenne(c, REPETITION_PART_MIN);
    }

    // La direction saisie aux boutons pour l'activité choisie, d'où viennent le vent ou les vagues selon sa saisie, en
    // degrés. Gardée dans la mémoire de l'application, à part pour le vent et pour les vagues, pour la prochaine saisie,
    // et écrite dans le champ ajouté de la session en cours. Le vent seul nourrit les mesures de voile : un vent changé
    // fait repartir la VMG de zéro, celle d'avant ne se rapportant pas au même vent.
    function saisirDirection(degres as Number) as Void {
        var direction = normaliserDegres(degres);
        var saisie = activiteCourante().saisie;
        _versionEntrees += 1;
        if (saisie == :vent) {
            if (direction != voile.directionVentDeg) {
                couperVmg();
            }
            voile.directionVentDeg = direction;
            voile.origineVent = :saisi;
        } else if (saisie != :aucune) {
            directionVaguesDeg = direction;
        } else {
            return;
        }
        if (Application has :Storage) {
            Application.Storage.setValue(cleDeMemoire(saisie), direction);
        }
        ecrireDirection();
    }

    // Le vent et les vagues redeviennent inconnus ; les dernières saisies restent en mémoire pour pré-remplir les
    // suivantes.
    function effacerDirection() as Void {
        _versionEntrees += 1;
        couperVmg();
        voile.directionVentDeg = null;
        voile.origineVent = null;
        directionVaguesDeg = null;
        ecrireDirection();
    }

    // La VMG de la session en cours repart de zéro ; rien hors session ni pour une activité sans vent.
    hidden function couperVmg() as Void {
        var m = mesures;
        if (m != null) {
            var recente = m.vmg;
            if (recente != null) {
                recente.couper();
            }
        }
    }

    // La direction connue de ce que saisit l'activité choisie (le vent ou les vagues) ; null si elle est inconnue ou
    // si l'activité ne saisit rien.
    function directionSaisie() as Number or Null {
        var saisie = activiteCourante().saisie;
        if (saisie == :vent) {
            return voile.ventConnu() ? voile.directionVentDeg : null;
        }
        return saisie != :aucune ? directionVaguesDeg : null;
    }

    // La dernière direction validée pour ce que saisit l'activité choisie, gardée dans la mémoire de l'application ;
    // null s'il n'y en a jamais eu.
    function derniereDirection() as Number or Null {
        if (!(Application has :Storage)) {
            return null;
        }
        var valeur = Application.Storage.getValue(cleDeMemoire(activiteCourante().saisie));
        if (valeur instanceof Lang.Number) {
            return valeur;
        }
        return null;
    }

    // La clé de la mémoire de la dernière direction validée d'une sorte de saisie : celle du vent, ou celle des vagues,
    // qu'elles se saisissent à l'ouverture ou au menu seulement.
    hidden function cleDeMemoire(saisie as Symbol) as String {
        return saisie == :vent ? CLE_DERNIER_VENT : CLE_DERNIERES_VAGUES;
    }

    // Les mesures de voile à montrer, recalculées avec le vent saisi : VMG moyenne et max des VMG_MOYENNE_S dernières
    // secondes (remplirVmg), angle au vent et amure des ALLURE_FENETRE_S dernières (remplirAllure) ; absents hors
    // session en cours et quand le GPS est perdu. Rien n'y dépend de l'heure : sans entrée nouvelle depuis le dernier
    // calcul (_versionEntrees, GPS perdu), le dernier résultat est rendu tel quel.
    function voileCourante() as MesuresVoile {
        var perdu = gpsPerdu();
        var cle = _versionEntrees * 2 + (perdu ? 1 : 0);
        if (cle == _cleVoile) {
            return voile;
        }
        _cleVoile = cle;
        var pas = null as [Float, Float, Float, Float] or Null;
        var recente = null as VmgRecente or Null;
        var m = mesures;
        if (etat == EN_COURS && !perdu && m != null) {
            var bords = m.bords;
            if (bords != null) {
                pas = bords.pasRecents(ALLURE_FENETRE_S, ALLURE_PART_MIN);
            }
            recente = m.vmg;
        }
        remplirAllure(voile, pas, voile.directionVentDeg);
        remplirVmg(voile, recente, voile.directionVentDeg);
        return voile;
    }

    // Le max à montrer sur l'écran « Général » et lequel (maxAMontrer, Bords.mc) : celui du dernier bord fini, sinon
    // celui des dernières secondes, calculé seulement quand il sert, sans bord fini à montrer.
    function maxAMontrerMaintenant() as [Symbol, Float or Null] {
        var m = mesures;
        var bords = m != null ? m.bords : null;
        return maxAMontrer(bords, bords != null && bords.aUnBordFini() ? null : maxRecent());
    }

    // Vrai quand la session tourne et que le GPS est perdu (SuiviGps) : l'écran le dit.
    function gpsPerdu() as Boolean {
        return etat == EN_COURS && gps.perdu(Time.now().value());
    }

    // La vitesse du moment, en m/s ; absente quand le GPS est perdu, que la dernière position n'en portait pas, ou hors
    // session.
    function vitesseDuMoment() as Float or Null {
        var m = mesures;
        return m != null ? gps.vitesseDuMoment(m, Time.now().value()) : null;
    }

    // La distance de la session, en mètres ; nulle hors session.
    function distanceM() as Float {
        var m = mesures;
        return m != null ? m.distanceM : 0.0f;
    }

    // Une date en secondes depuis l'ouverture de l'application. Les mesures travaillent en nombres à virgule de 32 bits,
    // qui ne distinguent plus deux secondes autour de 1,8 milliard (les dates depuis 1970) : elles reçoivent des
    // secondes comptées depuis une origine proche.
    hidden function secondesDepuisOrigine(dateS as Number) as Float {
        if (_origineS == null) {
            _origineS = dateS;
        }
        return (dateS - (_origineS as Number)).toFloat();
    }

    function recevoirFc(bpm as Number or Null) as Void {
        fcBpm = bpm;
    }

    function recevoirDuree(ms as Number or Null) as Void {
        dureeMs = ms;
    }

    // Vrai quand le GPS donne des positions utilisables.
    function gpsPret() as Boolean {
        return qualiteGps >= Position.QUALITY_USABLE;
    }

    // Meilleure vitesse récente, en m/s, rapportée à l'heure de la montre ; absente hors session.
    function maxRecent() as Float or Null {
        var m = mesures;
        return m != null ? m.maxRecent(secondesDepuisOrigine(Time.now().value())) : null;
    }

    // Le message bref, s'il est encore à montrer.
    function messageCourant() as String or Null {
        if (message != null && Time.now().value() > _messageJusquA) {
            message = null;
        }
        return message;
    }

    // Bouton du haut à droite, sans timer en cours : démarrer, mettre en pause (une fois confirmée, ChoixPause), reprendre.
    // La pause et la reprise se disent au téléphone, par le timer pour une session qui a couru avec lui, même fini.
    function demarrerOuPause() as Void {
        if (etat == AVANT_DEPART) {
            demarrer();
            return;
        }
        var commande = etat == EN_COURS ? CMD_PAUSE : CMD_REPRENDRE;
        if (commande == CMD_PAUSE) {
            mettreEnPause();
        } else {
            reprendre();
        }
        if (_avecTimer) {
            timer.noterPause(commande);
        } else {
            depart.noterPause(commande, maintenantMs());
        }
    }

    // --- La sortie commune avec le téléphone, sans timer (élément 377, Depart.mc). ---

    // L'heure, en millisecondes depuis 1970, celle du téléphone dès qu'il l'a dite.
    function maintenantMs() as Long {
        return timer.horloge.maintenant(System.getTimer());
    }

    // Vrai si un timer relie déjà cette session au téléphone : la sortie se tait, une pause ne passe que par un chemin.
    function parLeTimer() as Boolean {
        return _avecTimer;
    }

    // L'enregistrement voulu ici, tel qu'il se dit au téléphone sans timer : une montre qui refuse d'enregistrer ne le
    // retient pas, lui.
    function intention() as EtatEnregistrement {
        return etat == AVANT_DEPART || fermeture ? ENR_AUCUN : (etat == EN_PAUSE ? ENR_PAUSE : ENR_COURS);
    }

    // Le téléphone enregistre, sans timer : la session part ici aussi, pour la même sortie. Une séance choisie sur « Prêt »
    // n'est pas lancée : le départ demandé est celui du téléphone.
    function demarrerSansTimer(fiche as FicheRecue, departMs as Long, pause as Array<Number>) as Void {
        timer.choisie = null;
        demarrerAvecLeTelephone(fiche);
        depart.suivre(departMs, pause);
    }

    // Chaque seconde (ms : System.getTimer()) : le téléphone qui n'est pas parti se dit, à l'écran et au poignet ; en pause, il
    // attend la reprise.
    function attendreTelephone(ms as Number) as Void {
        if (!_avecTimer && etat == EN_COURS && depart.attendreTelephone(ms)) {
            vibrer();
        }
    }

    // Ce que l'écran doit dire du téléphone, à la place de la vitesse ; null le plus souvent.
    function bandeauTelephone() as Symbol or Null {
        return _avecTimer ? null : depart.bandeau(System.getTimer());
    }

    // --- La pause pendant un timer, partagée avec le téléphone (élément 353). ---

    // Vrai si la montre enregistre pour de bon : lu dans sa session, jamais déduit de l'état de l'application.
    function enregistreVraiment() as Boolean {
        var session = _session;
        return session != null && session.isRecording();
    }

    // Vrai si l'on peut dire à l'écran que la montre enregistre : elle le fait, ou la session court sans qu'une panne soit
    // sûre (la montre met parfois quelques secondes à le dire).
    function ditEnregistrer() as Boolean {
        return enregistreVraiment() || (etat == EN_COURS && !_surveillance.alerte);
    }

    // Vrai quand la session devrait enregistrer et que la montre ne le fait pas, essai de relance compris.
    function enregistrementPerdu() as Boolean {
        return etat == EN_COURS && !ditEnregistrer();
    }

    // Chaque seconde (ms : System.getTimer()) : une session en cours que la montre n'enregistre pas est relancée, et l'alerte
    // se donne si elle ne repart pas. Seul EN_COURS y donne droit : une pause, d'où qu'elle vienne, un enregistrement refusé
    // et une session finie n'y sont plus. L'état ne change pas ici : une panne dite en pause mettrait le téléphone en pause.
    function surveiller(ms as Number) as Void {
        if (etat != EN_COURS || fermeture) {
            _surveillance.oublier();
            return;
        }
        var suite = _surveillance.voir(ms, enregistreVraiment());
        if (suite == :relancer) {
            var parti = lancerSession();
            journalDeMiseAuPoint("relance " + (parti ? "acceptee" : "refusee"));
            suite = _surveillance.essayer(ms, parti, enregistreVraiment());
        }
        if (suite == :alerter) {
            vibrerAlerte();
        } else if (suite == :retablie) {
            vibrer();
        }
    }

    // Le seul départ de la session de la montre, premier ou repris : faux si elle refuse.
    hidden function lancerSession() as Boolean {
        var session = _session;
        if (session == null || departRefuse()) {
            return false;
        }
        try {
            return session.start();
        } catch (erreur) {
            return false;
        }
    }

    // Suite d'un départ ou d'une reprise voulus : vrai s'ils sont partis, et donc à dire par leur vibration. Pendant une
    // alerte, seule une montre qui enregistre compte ; sinon l'alerte reste, et surveiller continue.
    hidden function suivreDepart(parti as Boolean) as Boolean {
        var bien = parti && (!_surveillance.alerte || enregistreVraiment());
        _surveillance.repartir(System.getTimer(), !bien);
        return bien;
    }

    // L'enregistrement d'ici, tel qu'il se dit au téléphone.
    function enregistrement() as EtatEnregistrement {
        return etat == EN_PAUSE ? ENR_PAUSE : (enregistreVraiment() ? ENR_COURS : ENR_AUCUN);
    }

    // Lie la session en cours au timer qui court avec elle : leurs pauses se partagent, même le timer fini. Une session
    // partie après lui n'a rien à voir avec ce que fait le téléphone.
    function relierAuTimer() as Void {
        if (etat != AVANT_DEPART && timer.actif()) {
            _avecTimer = true;
        }
    }

    // Vrai si un appui sur le haut droit a quelque chose à reprendre : le timer, la session d'ici, ou, sans session ici,
    // celle du téléphone. Une session qui tourne ici n'attend pas le téléphone, qui peut s'être tu en pause.
    function quelqueChoseEnPause() as Boolean {
        var c = timer.courant();
        return (c != null && c.etat == TIMER_PAUSE) || etat == EN_PAUSE || (etat == AVANT_DEPART && timer.telephone == ENR_PAUSE);
    }

    // Tout en pause : le timer, et l'enregistrement des deux côtés.
    function toutMettreEnPause() as Void {
        effacerMessage();
        timer.commander(CMD_PAUSE);
        arreter();
        if (_avecTimer || etat == AVANT_DEPART) {
            timer.noterPause(CMD_PAUSE);
        }
    }

    // Reprend tout ce qui est en pause, des deux côtés.
    function toutReprendre() as Void {
        timer.commander(CMD_REPRENDRE);
        var enPause = etat == EN_PAUSE;
        if (enPause) {
            relancer();
        }
        // Une pause demandée au téléphone se lève même s'il n'a pas encore répondu : il se dit alors toujours en cours.
        if ((enPause && _avecTimer) || timer.telephone == ENR_PAUSE || timer.pauseSansReponse()) {
            timer.noterPause(CMD_REPRENDRE);
            // Tenu pour reparti : s'il ne l'est pas, son prochain message le redira.
            if (timer.telephone == ENR_PAUSE) {
                timer.telephone = ENR_COURS;
            }
        }
    }

    // La pause ou la reprise d'enregistrement que le téléphone vient de dire, par le timer ou sans lui ; vrai si elle a
    // changé quelque chose ici. Elle arrive parfois tard : une pause ne vaut que si le téléphone y est encore, sa session
    // peut être finie depuis.
    function suivrePause() as Boolean {
        var c = timer.course;
        var derniere = _avecTimer && c != null ? c.pauseEnr : depart.pause;
        if (derniere.size() != 2 || fermeture) {
            return false;
        }
        if (derniere[0] == CMD_PAUSE) {
            if (etat != EN_COURS || (_avecTimer ? timer.telephone : depart.telephone) != ENR_PAUSE) {
                return false;
            }
            mettreEnPause();
        } else {
            if (etat != EN_PAUSE) {
                return false;
            }
            reprendre();
        }
        return true;
    }

    // « Enregistrer ici » : la session part, ou repart si la montre l'avait arrêtée d'elle-même.
    function enregistrerIci() as Void {
        if (etat == AVANT_DEPART) {
            demarrer();
        } else {
            reprendre();
        }
    }

    // L'activité choisie (table des activités, Activites.mc), refaite seulement quand le code choisi change.
    function activiteCourante() as Activite {
        var choisie = _choisie;
        if (choisie == null || choisie.code != activite) {
            choisie = activiteDeCode(activite);
            _choisie = choisie;
        }
        return choisie;
    }

    // Les options de la session de la montre pour l'activité choisie : son nom, l'activité de Garmin qui la range.
    function optionsDeSession() as { :name as String, :sport as Activity.Sport, :subSport as Activity.SubSport } {
        var choisie = activiteCourante();
        return {
            :name => choisie.nomAffiche(),
            :sport => sportGarmin(choisie.rangement),
            :subSport => Activity.SUB_SPORT_GENERIC
        };
    }

    function demarrer() as Void {
        if (!(Toybox has :ActivityRecording)) {
            return;
        }
        var choisie = activiteCourante();
        var session = ActivityRecording.createSession(optionsDeSession());
        ecrireActivite(session, choisie);
        if (choisie.saisitDirection()) {
            creerChampDirection(session, choisie.saisie != :vent);
        }
        // Après les autres : s'il n'a pas sa place, c'est lui qui manque.
        creerChampTimers(session);
        // Le choix utilisé est proposé à l'ouverture suivante.
        if (Application has :Storage) {
            Application.Storage.setValue(CLE_DERNIERE_ACTIVITE, choisie.codeFit);
            Application.Storage.setValue(CLE_DERNIER_ID, choisie.id);
        }
        // Sur l'eau, les mouvements du poignet, pour le pumping.
        var mouvements = choisie.saisitDirection() ? mouvementsDe(session) : null;
        // Refusée, la session reste : ses champs y sont liés, et surveiller la relance.
        _session = session;
        var partie = suivreDepart(lancerSession());
        if (mouvements != null) {
            mouvements.ecouter();
        }
        _mouvements = mouvements;
        mesures = new Mesures(choisie.avecVent());
        repetition = new VitesseRepetition();
        positionsVues = false;
        _versionEntrees += 1;
        dureeMs = 0;
        message = null;
        etat = EN_COURS;
        if (partie) {
            vibrer();
        }
        timer.commencerSession();
        // La séance choisie part avec la session, sauf si un timer court déjà.
        var seance = timer.choisie;
        if (seance != null && !timer.actif()) {
            timer.lancer(seance);
        }
        timer.choisie = null;
        depart.ouvrir(maintenantMs());
        relierAuTimer();
    }

    // Le téléphone enregistre : la session démarre ici aussi, pour la même activité (fiche, null si le message n'en porte
    // pas : un fractionné), sans passer par la boussole ; la liste d'ici pleine, pour sa famille. Le vent ou les vagues déjà
    // retenus sur « Prêt » restent, si l'activité du téléphone les saisit aussi.
    function demarrerAvecLeTelephone(fiche as FicheRecue or Null) as Void {
        var avant = ouverture.phase == :pret && directionSaisie() != null ? activiteCourante().saisie : :aucune;
        var code = fiche != null ? ajouterRecue(fiche) : FAMILLE_ENTRAINEMENT;
        activite = code != null ? code : familleDeCode((fiche as FicheRecue)[2] as Number);
        var saisie = activiteCourante().saisie;
        if (avant == :aucune || saisie == :aucune || (avant == :vent) != (saisie == :vent)) {
            effacerDirection();
        }
        ouverture.phase = :pret;
        demarrer();
    }

    // La vraie activité, par son code, dans un champ ajouté au résumé de la session, pour que Tracker la relise. Le
    // champ reste tenu jusqu'à la fin de la session (_champActivite) : un champ que plus rien ne tient n'est pas écrit.
    hidden function ecrireActivite(session as ActivityRecording.Session, choisie as Activite) as Void {
        if (!(Toybox has :FitContributor)) {
            return;
        }
        var champ = session.createField("activite", CHAMP_ACTIVITE_ID, FitContributor.DATA_TYPE_UINT16, {
            :mesgType => FitContributor.MESG_TYPE_SESSION
        });
        champ.setData(choisie.codeFit);
        _champActivite = champ;
        var id = choisie.id;
        if (id != null && id.length() < ACTIVITE_TEXTE_MAX) {
            var texte = session.createField("activite_id", CHAMP_ACTIVITE_TEXTE_ID, FitContributor.DATA_TYPE_STRING, {
                :mesgType => FitContributor.MESG_TYPE_SESSION,
                :count => ACTIVITE_TEXTE_MAX
            });
            texte.setData(id);
            _champActiviteTexte = texte;
        }
    }

    // Le champ de la direction saisie au résumé de la session, « vagues » pour une activité de vagues, « vent » sinon,
    // rempli de la direction connue au départ.
    hidden function creerChampDirection(session as ActivityRecording.Session, vagues as Boolean) as Void {
        if (!(Toybox has :FitContributor)) {
            return;
        }
        _champDirection = session.createField(vagues ? "vagues" : "vent", vagues ? CHAMP_VAGUES_ID : CHAMP_VENT_ID, FitContributor.DATA_TYPE_UINT16, {
            :mesgType => FitContributor.MESG_TYPE_SESSION,
            :units => "deg"
        });
        ecrireDirection();
    }

    // La direction connue, dans le champ de la session en cours ; la valeur absente du format si elle est inconnue.
    hidden function ecrireDirection() as Void {
        var champ = _champDirection;
        if (champ != null) {
            var direction = directionSaisie();
            champ.setData(direction != null ? direction : DIRECTION_ABSENTE_FIT);
        }
    }

    // Le champ du journal des timers, vide. Un message trop long pour la montre (plus de 256 octets, essayé au simulateur)
    // ferme l'application sans que try n'y puisse rien, juste avant le départ de la session : la mémoire de l'application
    // garde donc une marque le temps de la création. Retrouvée au départ suivant, ce champ-là n'est plus jamais demandé, et
    // la session part sans lui.
    hidden function creerChampTimers(session as ActivityRecording.Session) as Void {
        _champTimers = null;
        if (!(Toybox has :FitContributor) || !(Application has :Storage) || estNombre(Application.Storage.getValue(CLE_JOURNAL_ESSAI) as Object or Null, JOURNAL_MOTS)) {
            return;
        }
        Application.Storage.setValue(CLE_JOURNAL_ESSAI, JOURNAL_MOTS);
        try {
            var champ = session.createField("timers", CHAMP_TIMERS_ID, FitContributor.DATA_TYPE_UINT16, {
                :mesgType => FitContributor.MESG_TYPE_SESSION,
                :count => JOURNAL_MOTS
            });
            champ.setData(journalDesTimers([] as Array<CourseTimer>, JOURNAL_MOTS));
            _champTimers = champ;
        } catch (erreur) {
            journalDeMiseAuPoint("champ des timers refuse");
        }
        Application.Storage.deleteValue(CLE_JOURNAL_ESSAI);
    }

    // Le journal des timers, réécrit s'il ne dit plus tout : chaque seconde, et une dernière fois avant d'enregistrer. Un
    // échec laisse la session telle quelle.
    function ecrireJournal() as Void {
        var champ = _champTimers;
        if (champ == null || !timer.journalAEcrire) {
            return;
        }
        try {
            champ.setData(journalDesTimers(timer.pourLeJournal(), JOURNAL_MOTS));
            timer.journalAEcrire = false;
        } catch (erreur) {
            journalDeMiseAuPoint("journal des timers non ecrit");
        }
    }

    // Le message bref s'efface : il ne vaut que pour l'état où il est né (un refus d'enregistrement ne se lit plus après
    // une reprise, une nouvelle pause ou le menu rouvert).
    function effacerMessage() as Void {
        message = null;
    }

    // La session en cours mise en pause, avec une vibration.
    function mettreEnPause() as Void {
        effacerMessage();
        arreter();
        vibrer();
    }

    // La session reprise, avec une vibration si la montre l'accepte.
    function reprendre() as Void {
        if (relancer()) {
            vibrer();
        }
    }

    // Vrai si la montre enregistre, ou l'accepte ; sinon la session est en cours pour l'application, et surveiller s'en
    // occupe.
    hidden function relancer() as Boolean {
        effacerMessage();
        var partie = true;
        if (sessionGardee() && !enregistreVraiment()) {
            partie = lancerSession();
            var mouvements = _mouvements;
            if (mouvements != null) {
                mouvements.ecouter();
            }
        }
        var m = mesures;
        if (m != null) {
            m.reprendre();
        }
        _versionEntrees += 1;
        etat = EN_COURS;
        return suivreDepart(partie);
    }

    // Termine la session en l'enregistrant, depuis la session en cours comme depuis la pause, puis ferme l'application.
    // Si la montre refuse l'enregistrement, la session reste en pause et gardée : l'écran le dit, le menu permet de
    // réessayer ou de supprimer, et une fermeture de l'application réessaie d'elle-même (sauverAvantFermeture).
    function enregistrer() as Void {
        arreter();
        var session = _session;
        finirEnregistrement(session == null || sauver(session));
    }

    // La session en cours s'arrête sans vibrer (celle de l'enregistrement suit) : chronomètre et fenêtres comme à une
    // pause, d'où elle reste si l'enregistrement est refusé.
    function arreter() as Void {
        if (etat != EN_COURS) {
            return;
        }
        // Une pause voulue : plus rien à relancer.
        _surveillance.oublier();
        arreterSession(_session);
        var m = mesures;
        if (m != null) {
            m.pause();
        }
        repetition.couper();
        _versionEntrees += 1;
        etat = EN_PAUSE;
    }

    // La session de la montre s'arrête, si elle enregistre.
    hidden function arreterSession(session as ActivityRecording.Session or Null) as Void {
        var mouvements = _mouvements;
        if (mouvements != null) {
            mouvements.arreter();
        }
        if (session != null && session.isRecording()) {
            session.stop();
        }
    }

    // La suite d'« Enregistrer », la session arrêtée : gardee, vrai quand la montre l'a enregistrée (ou qu'il n'y en
    // avait pas), et l'application se ferme ; faux quand elle a refusé, et la session reste en pause, gardée.
    function finirEnregistrement(gardee as Boolean) as Void {
        if (!gardee) {
            journalDeMiseAuPoint("enregistrement refuse");
            montrerMessage(Rez.Strings.EnregistrementRefuse, MESSAGE_ERREUR_S);
            vibrer();
            return;
        }
        if (_session != null) {
            _session = null;
            journalDeMiseAuPoint("session enregistree (menu)");
        }
        vibrer();
        terminerEtQuitter(Rez.Strings.SessionEnregistree);
    }

    // Vrai tant qu'une session commencée n'est ni enregistrée ni supprimée : la fermeture de l'application
    // l'enregistrerait.
    function sessionGardee() as Boolean {
        return _session != null;
    }

    // Enregistre la session dans la montre ; faux si la montre refuse (ou si la démonstration simule un refus).
    hidden function sauver(session as ActivityRecording.Session) as Boolean {
        if (refusSimule()) {
            return false;
        }
        // L'heure de la montre a pu être corrigée depuis la dernière écriture : le journal est refait dans tous les cas.
        timer.journalAEcrire = true;
        ecrireJournal();
        try {
            return session.save();
        } catch (erreur) {
            return false;
        }
    }

    hidden function montrerMessage(texte as ResourceId, dureeS as Number) as Void {
        message = WatchUi.loadResource(texte) as String;
        _messageJusquA = Time.now().value() + dureeS;
        WatchUi.requestUpdate();
    }

    // Termine la session sans la garder, puis ferme l'application.
    function supprimer() as Void {
        var session = _session;
        _session = null;
        if (session != null) {
            arreterSession(session);
            session.discard();
            journalDeMiseAuPoint("session supprimee (menu)");
        }
        terminerEtQuitter(Rez.Strings.SessionSupprimee);
    }

    // La session est déjà enregistrée ou supprimée (et oubliée : la fermeture ne l'enregistre pas une seconde fois) :
    // le message bref reste à l'écran FERMETURE_MS, puis l'application rend la main à la montre, comme les activités
    // d'origine de la montre.
    hidden function terminerEtQuitter(texte as ResourceId) as Void {
        // Le timer s'arrête avec la session, comme au téléphone, et celui du téléphone avec lui.
        if (timer.commander(CMD_ARRETER)) {
            direLeTimerAuTelephone();
        }
        timer.retenirLaFin();
        timer.taire();
        _surveillance.oublier();
        retenirLaFin();
        etat = AVANT_DEPART;
        _avecTimer = false;
        _versionEntrees += 1;
        mesures = null;
        dureeMs = null;
        _champDirection = null;
        _champActivite = null;
        _champActiviteTexte = null;
        _champTimers = null;
        _mouvements = null;
        fermeture = true;
        if (quitterALaFin) {
            var minuteur = new Timer.Timer();
            minuteur.start(method(:quitter), FERMETURE_MS, false);
            _minuteurFermeture = minuteur;
        }
        direLeDepartAuTelephone(self);
        montrerMessage(texte, MESSAGE_S);
    }

    // La fin voulue de cette session, gardée pour les ouvertures suivantes : ce que le téléphone continue ne la relance pas.
    // Une fermeture subie (sauverAvantFermeture) n'y passe pas : la session peut alors repartir avec le téléphone.
    hidden function retenirLaFin() as Void {
        if (depart.departMs == null) {
            return;
        }
        var maintenant = maintenantMs();
        depart.finir(maintenant, !_avecTimer);
        if (Application has :Storage) {
            Application.Storage.setValue(CLE_DERNIERE_FIN, ecrireInstant(maintenant) as Array<Application.Storage.ValueType>);
        }
    }

    // Ferme l'application ; onStop de l'application suit, sans session à enregistrer.
    function quitter() as Void {
        System.exit();
    }

    // Fermeture de l'application avec une session commencée : elle est enregistrée plutôt que perdue.
    function sauverAvantFermeture() as Void {
        var session = _session;
        _session = null;
        fermeture = true;
        _surveillance.oublier();
        if (session != null) {
            arreterSession(session);
            journalDeMiseAuPoint(sauver(session) ? "session enregistree (fermeture)" : "enregistrement refuse (fermeture)");
        }
    }

    function vibrer() as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(VIBRATION_FORCE, VIBRATION_MS)]);
        }
    }

    // La pause est demandée : autre chose que la vibration de la vraie pause, pour les distinguer sans regarder.
    function vibrerDemande() as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([
                new Attention.VibeProfile(VIBRATION_FORCE, VIBRATION_DEMANDE_MS),
                new Attention.VibeProfile(0, VIBRATION_DEMANDE_MS),
                new Attention.VibeProfile(VIBRATION_FORCE, VIBRATION_DEMANDE_MS)
            ]);
        }
    }

    // La montre n'enregistre pas : à ne confondre ni avec une pause, ni avec une phase du timer.
    function vibrerAlerte() as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([
                new Attention.VibeProfile(100, VIBRATION_ALERTE_MS),
                new Attention.VibeProfile(0, VIBRATION_ALERTE_SILENCE_MS),
                new Attention.VibeProfile(100, VIBRATION_ALERTE_MS),
                new Attention.VibeProfile(0, VIBRATION_ALERTE_SILENCE_MS),
                new Attention.VibeProfile(100, VIBRATION_ALERTE_MS)
            ]);
        }
    }

    // La montre arrête la session dans le dos de l'application, qui n'en sait rien (scénario « relance »).
    (:debug)
    function perdreLaSession() as Void {
        var session = _session;
        if (session != null) {
            session.stop();
        }
    }
}
