import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// La liaison avec Tracker sur le téléphone, par messages que Garmin Connect transporte (WatchLink.java, côté Android,
// src/hooks/watchTimer.ts). Rien n'en dépend : sans téléphone, la montre fait tout seule.
//
// De la montre : « h » (bonjour, avec le compteur de la montre ; q à 1 pour demander l'heure, les listes et le timer ; v, la
// version des listes gardées ici), « tm » (le timer et ses commandes, répété tant que le téléphone ne le connaît pas),
// « ok » (timer reçu), « fc » (la fréquence cardiaque).
// Du téléphone : « h » (son heure), « cfg » (les listes : a les activités, p les séances de fractionné, u les timers, v leur
// version), « tm » (le timer, avec r à 1 s'il enregistre et e à 1 s'il faut y ouvrir Tracker pour enregistrer). Un message
// est une photo de l'état, jamais un ordre : le perdre ou le recevoir deux fois ne change rien.
//
// Les listes (élément 363) : v est un entier que le téléphone tire de leur contenu, 0 ici sans liste ou sans version. La
// montre dit bonjour, q à 1, tant que le téléphone ne lui a pas confirmé, pendant cette ouverture, qu'elle a les bonnes :
// par un « cfg » de même version, réduit à v s'il n'a rien à lui apprendre. Des listes reçues se confirment donc par un
// « bonjour » à leur version. Le téléphone les redit de lui-même quand elles changent. Un téléphone d'avant envoie un
// « cfg » sans v : il compte comme une confirmation ; une montre d'avant ne met pas de v dans « h ».
//
// La pause de l'enregistrement (élément 353) tient dans deux clés de « tm » et de « ok », absentes d'une version d'avant,
// qui les ignore : s, la dernière pause ou reprise faite à la main d'un côté ou de l'autre, [0 pause ou 1 reprise,
// millisecondes depuis le départ du timer], vide sans aucune ; p, l'enregistrement de celui qui envoie (0 aucun, 1 en
// cours, 2 en pause), et dans « ok » celui du téléphone tel que la montre le connaît. On ne suit qu'une pause plus récente
// que celle connue. Jamais une commande n° 4 dans c : l'autre version refuserait tout le message.
//
// Une séance « Timer » (muscu) porte k à 1 dans « tm », celle du téléphone (élément 355) comme celle choisie ici (élément
// 364) : chacun la montre, sans enregistrer ni la prendre pour les répétitions de sa trace ; r y est toujours à 0, pour une
// version d'avant, qui ne lit pas k et la compte comme un fractionné sans enregistrement.
//
// Une sortie sans timer (élément 377, Depart.mc) passe par « en », dans les deux sens, une photo de l'enregistrement de celui
// qui envoie : i, le départ, qui nomme la sortie des deux côtés, et d, l'heure de l'envoi, tous deux [secondes depuis 1970,
// millisecondes] ; p, l'enregistrement voulu (0 aucun, 1 en cours, 2 en pause) ; s, la dernière pause ou reprise faite à la
// main, comme dans « tm », en millisecondes depuis i. Du téléphone : a, la fiche de l'activité, et e à 1 s'il faut y ouvrir
// Tracker pour enregistrer. De la montre : a, l'identifiant de l'activité, vide pour une famille seule, et c, le code écrit
// dans le fichier FIT.
// À chaque « en » récent, une seule réponse : « en » si l'autre a quelque chose à apprendre, sinon l'accusé « ek », { i, p, s }
// repris du message ; il ne se répond pas, l'échange s'arrête donc toujours. Un « en » trop vieux est ignoré, sans réponse :
// le téléphone le redira. Pendant un timer, « tm » fait tout : aucun « en » ne part, et l'accusé rend dans s la pause que la
// sortie connaît, pour que le téléphone ne croie pas la sienne suivie. Une version d'avant ignore « en » comme « ek ».
//
// La fréquence cardiaque part par ici car la montre coupe sa propre diffusion dès qu'une application Connect IQ s'ouvre,
// et qu'aucune ne peut s'annoncer comme une ceinture : { "t" => "fc", "b" => battements par minute, "s" => date de la
// mesure, en secondes depuis 1970 }. Le fichier de la montre la garde de toute façon.

// Clé de la version des listes gardées dans la mémoire de l'application.
const CLE_VERSION_LISTES = "versionListes";
// Écart entre deux « bonjour » : tant que le téléphone n'a pas répondu, puis les suivants, qui affinent l'heure ; le lent,
// aussi tant qu'il a donné l'heure sans confirmer les listes.
const BONJOUR_SECONDES = 5;
const BONJOUR_LENT_SECONDES = 30;
const BONJOURS_VITE = 4;
const HEURES_VOULUES = 3;
// Répétition d'un timer que le téléphone ne connaît pas encore : d'abord vite, puis lentement.
const TIMER_REDIT_S = 4;
const TIMER_REDIT_LENT_S = 30;
const TIMER_ESSAIS_VITE = 10;
// Sans réponse du téléphone après ce délai, l'écran du timer le dit.
const TELEPHONE_MUET_S = 12;

class Liaison extends Communications.ConnectionListener {

    hidden var _enregistreur as Enregistreur;
    hidden var _cadence as CadenceEnvoi = new CadenceEnvoi();
    // Bonjours envoyés, heures reçues, date du dernier bonjour.
    hidden var _bonjours as Number = 0;
    hidden var _heures as Number = 0;
    hidden var _bonjourS as Number = 0;
    // La version des listes gardées ici, 0 inconnue ; vrai quand le téléphone l'a confirmée pendant cette ouverture ; vrai
    // quand des listes viennent d'arriver, à lui dire sans attendre le prochain bonjour.
    hidden var _version as Number = 0;
    hidden var _listesSures as Boolean = false;
    hidden var _listesADire as Boolean = false;
    // Timer à dire : première et dernière date d'envoi, nombre d'envois.
    hidden var _direDepuisS as Number or Null = null;
    hidden var _ditS as Number = 0;
    hidden var _dits as Number = 0;
    // Accusé dû au téléphone : son timer, le nombre de commandes connues ici.
    hidden var _accuse as Dictionary or Null = null;
    // De même pour la sortie sans timer, à part : l'un n'efface pas l'autre.
    hidden var _accuseDepart as Dictionary or Null = null;
    // Vrai quand le téléphone a dit devoir être ouvert pour enregistrer.
    hidden var _ouvrirTelephone as Boolean = false;
    // Le départ du dernier timer du téléphone qui a fait démarrer (ou trouvé en cours) une session ici.
    hidden var _sessionDe as Long or Null = null;

    function initialize(enregistreur as Enregistreur) {
        Communications.ConnectionListener.initialize();
        _enregistreur = enregistreur;
        var gardee = (Application has :Storage) ? Application.Storage.getValue(CLE_VERSION_LISTES) as Object or Null : null;
        _version = entierEntre(gardee, 1, 0x7FFFFFFF) ? gardee as Number : 0;
    }

    // Écoute le téléphone ; les messages arrivés avant l'ouverture sont rendus aussitôt.
    function ouvrir() as Void {
        if (Communications has :registerForPhoneAppMessages) {
            Communications.registerForPhoneAppMessages(method(:recevoirMessage));
        }
    }

    // Vrai si le timer d'ici court sans que le téléphone le suive, alors qu'il est à portée.
    function telephoneMuet() as Boolean {
        if (!System.getDeviceSettings().phoneConnected) {
            return false;
        }
        var depuis = _direDepuisS;
        return _ouvrirTelephone || (depuis != null && _enregistreur.timer.aDire && Time.now().value() - depuis > TELEPHONE_MUET_S);
    }

    // Vrai si le téléphone enregistre toujours, l'enregistrement mis en pause ici depuis un moment, à portée ou non.
    function telephoneEnregistreEncore() as Boolean {
        return _enregistreur.timer.telephoneEnregistreEncore(TELEPHONE_MUET_S * 1000);
    }

    // Un message au plus, le plus pressé d'abord : les accusés, le timer, la sortie sans timer, le bonjour, puis la fréquence
    // cardiaque. À chaque seconde, et dès qu'une commande change le timer ou la session (bpm null).
    function envoyer(bpm as Number or Null) as Void {
        var maintenant = heure();
        var timer = _enregistreur.timer;
        if (!timer.aDire) {
            _direDepuisS = null;
            _dits = 0;
        } else if (_direDepuisS == null) {
            _direDepuisS = maintenant;
            _dits = 0;
        }
        if (!(Communications has :transmit) || !aPortee() || !_cadence.peutPartir(maintenant)) {
            return;
        }
        var message = _accuse;
        var depart = _enregistreur.depart;
        if (message != null) {
            _accuse = null;
        } else if (_accuseDepart != null) {
            message = _accuseDepart;
            _accuseDepart = null;
        } else if (timer.aDire && (_dits == 0 || maintenant - _ditS >= (_dits < TIMER_ESSAIS_VITE ? TIMER_REDIT_S : TIMER_REDIT_LENT_S))) {
            message = messageDuTimer();
            _ditS = maintenant;
            _dits += 1;
        } else if (!_enregistreur.parLeTimer() && depart.envoiDu(maintenant)) {
            message = messageDuDepart();
            depart.dit(maintenant);
        } else if (bonjourDu(maintenant)) {
            message = { "t" => "h", "m" => System.getTimer(), "q" => _heures == 0 || !_listesSures ? 1 : 0, "v" => _version };
            _bonjourS = maintenant;
            _bonjours += 1;
            _listesADire = false;
        } else if (bpm != null && bpm > 0) {
            message = { "t" => "fc", "b" => bpm, "s" => maintenant };
        }
        if (message == null) {
            return;
        }
        _cadence.parti(maintenant);
        try {
            transmettre(message);
        } catch (erreur) {
            _cadence.rendu(false, maintenant);
        }
    }

    // L'heure, en secondes, et la présence du téléphone, que les essais remplacent aussi.
    function heure() as Number {
        return Time.now().value();
    }

    function aPortee() as Boolean {
        return System.getDeviceSettings().phoneConnected;
    }

    // Vrai si un bonjour est à dire : le premier, des listes à accuser, puis à intervalles tant qu'il manque des réponses
    // qui affinent l'heure (vite) ou la confirmation des listes (lentement, une fois l'heure sue).
    hidden function bonjourDu(maintenant as Number) as Boolean {
        if (_bonjours == 0 || _listesADire) {
            return true;
        }
        var heureVoulue = _heures < HEURES_VOULUES;
        var vite = _bonjours < BONJOURS_VITE || (_heures > 0 && heureVoulue);
        return (heureVoulue || !_listesSures) && maintenant - _bonjourS >= (vite ? BONJOUR_SECONDES : BONJOUR_LENT_SECONDES);
    }

    // L'envoi seul, que les essais remplacent : le simulateur se fige sur un message sans application ouverte.
    function transmettre(message as Dictionary) as Void {
        Communications.transmit(message as Dictionary<Communications.TransmitKeyType, Communications.TransmitType>, null, self);
    }

    // Une commande vient de changer le timer : le dire sans attendre la seconde ni le délai de répétition.
    function direLeTimer() as Void {
        _dits = 0;
        envoyer(null);
    }

    // De même pour une session partie, mise en pause, reprise ou finie ici : ce message vaut aussi l'accusé qui attendait.
    function direLeDepart() as Void {
        if (_enregistreur.depart.envoiDu(heure())) {
            _accuseDepart = null;
        }
        envoyer(null);
    }

    hidden function messageDuTimer() as Dictionary or Null {
        var c = _enregistreur.timer.course;
        if (c == null) {
            return null;
        }
        var id = _enregistreur.activiteCourante().id;
        var message = {
            "t" => "tm",
            "i" => ecrireInstant(c.departMs),
            "n" => c.nom,
            "w" => c.blocs,
            "c" => c.commandes,
            "r" => _enregistreur.etat != AVANT_DEPART && !_enregistreur.fermeture && !c.muscu ? 1 : 0,
            "a" => id != null ? id : "",
            "s" => c.pauseEnr,
            "p" => _enregistreur.fermeture ? ENR_AUCUN : _enregistreur.enregistrement()
        } as Dictionary;
        if (c.muscu) {
            message.put("k", 1);
        }
        return message;
    }

    // La sortie sans timer, telle qu'elle est ici ; null avant la première.
    hidden function messageDuDepart() as Dictionary or Null {
        var depart = _enregistreur.depart;
        var ms = depart.departMs;
        if (ms == null) {
            return null;
        }
        var activite = _enregistreur.activiteCourante();
        var id = activite.id;
        return {
            "t" => "en",
            "i" => ecrireInstant(ms),
            "d" => ecrireInstant(_enregistreur.maintenantMs()),
            "p" => _enregistreur.intention(),
            "s" => depart.pause,
            "a" => id != null ? id : "",
            "c" => activite.codeFit
        };
    }

    function onComplete() as Void {
        _cadence.rendu(true, Time.now().value());
    }

    function onError() as Void {
        _cadence.rendu(false, Time.now().value());
    }

    function recevoirMessage(message as Communications.PhoneAppMessage) as Void {
        recevoir(message.data as Object or Null);
    }

    // Un message du téléphone ; ce qui n'a pas la forme attendue est ignoré.
    function recevoir(contenu as Object or Null) as Void {
        if (!(contenu instanceof Lang.Dictionary) || _enregistreur.fermeture) {
            return;
        }
        var type = contenu["t"] as Object or Null;
        if ("h".equals(type)) {
            var heure = lireInstant(contenu["i"] as Object or Null);
            var depart = contenu["m"];
            if (heure != null && depart instanceof Lang.Number) {
                _enregistreur.timer.horloge.lireTelephone(heure, depart, System.getTimer());
                _heures += 1;
            }
        } else if ("cfg".equals(type)) {
            recevoirReglages(contenu as Dictionary);
        } else if ("ok".equals(type)) {
            // Le téléphone connaît ce timer et ses n commandes : plus rien à lui redire, sauf une commande faite ici pendant
            // que l'accusé était en route.
            var c = _enregistreur.timer.course;
            var connu = lireInstant(contenu["i"] as Object or Null);
            var nombre = contenu["n"];
            var pause = lirePause(contenu["s"] as Object or Null);
            if (c != null && connu != null && c.departMs == connu && nombre instanceof Lang.Number && nombre >= c.commandes.size() / 2
                && (pause == null || !pausePlusRecente(c.pauseEnr, pause))) {
                _enregistreur.timer.aDire = false;
            }
        } else if ("tm".equals(type)) {
            recevoirTimer(contenu as Dictionary);
        } else if ("en".equals(type)) {
            recevoirDepart(contenu as Dictionary);
        } else if ("ek".equals(type)) {
            var depart = lireInstant(contenu["i"] as Object or Null);
            var pause = lirePause(contenu["s"] as Object or Null);
            if (depart != null && pause != null) {
                _enregistreur.depart.entendre(depart, pause);
            }
        }
    }

    // Les listes du téléphone, gardées pour les prochaines ouvertures. Celle des activités ne change pas sous les doigts :
    // elle ne vaut tout de suite que sur l'écran des familles.
    //
    // Un message resté en attente depuis une ouverture d'avant, rendu avant tout bonjour, ne confirme rien : le téléphone a
    // pu changer depuis.
    hidden function recevoirReglages(contenu as Dictionary) as Void {
        var activites = contenu["a"] as Object or Null;
        var seances = contenu["p"] as Object or Null;
        var timers = contenu["u"] as Object or Null;
        var version = contenu["v"] as Object or Null;
        var datees = entierEntre(version, 1, 0x7FFFFFFF);
        var memes = datees && _version == version as Number;
        if (!datees || memes) {
            _listesSures = _bonjours > 0;
        }
        if (!(activites instanceof Lang.Array) && !(seances instanceof Lang.Array) && !(timers instanceof Lang.Array)) {
            return;
        }
        // Des listes redites sont à accuser même quand on les a : le téléphone ne le savait pas.
        _listesADire = datees;
        if (memes) {
            return;
        }
        // La version n'est gardée qu'avec des listes toutes gardées : la prochaine ouverture les redemande sinon.
        oublierVersion();
        var gardees = true;
        if (activites instanceof Lang.Array) {
            gardees = garder(CLE_ACTIVITES, activites) && gardees;
            if (_enregistreur.etat == AVANT_DEPART && _enregistreur.ouverture.phase == :famille) {
                retenirActivites(activites);
            }
        }
        if (seances instanceof Lang.Array) {
            gardees = garder(CLE_SEANCES, seances) && gardees;
            _enregistreur.timer.retenirSeances(seances);
        }
        if (timers instanceof Lang.Array) {
            gardees = garder(CLE_TIMERS, timers) && gardees;
            _enregistreur.timer.retenirTimers(timers);
            _enregistreur.ouverture.suivreTimers(_enregistreur);
        }
        if (datees) {
            _listesSures = false;
            _version = version as Number;
            if (gardees && (Application has :Storage)) {
                Application.Storage.setValue(CLE_VERSION_LISTES, _version);
            }
        }
        WatchUi.requestUpdate();
    }

    hidden function oublierVersion() as Void {
        _version = 0;
        if (Application has :Storage) {
            Application.Storage.deleteValue(CLE_VERSION_LISTES);
        }
    }

    // Vrai si la liste est dans la mémoire de l'application ; faux, mémoire pleine : elle vaut pour cette fois.
    hidden function garder(cle as String, valeur as Array) as Boolean {
        if (Application has :Storage) {
            try {
                Application.Storage.setValue(cle, valeur as Array<Application.Storage.ValueType>);
                return true;
            } catch (erreur) {
            }
        }
        return false;
    }

    hidden function recevoirTimer(contenu as Dictionary) as Void {
        var depart = lireInstant(contenu["i"] as Object or Null);
        var blocs = lireBlocs(contenu["w"] as Object or Null);
        var commandes = lireCommandes(contenu["c"] as Object or Null);
        var nom = contenu["n"];
        if (depart == null || blocs == null || commandes == null) {
            return;
        }
        var timer = _enregistreur.timer;
        // Un timer clos ici avec sa session : ni repris, ni session relancée ; sa fin est redite au téléphone.
        var fin = timer.finRetenue(depart);
        if (fin != null) {
            var closes = [] as Array<Number>;
            closes.addAll(commandes);
            closes.add(CMD_ARRETER);
            closes.add(fin);
            _accuse = { "t" => "tm", "i" => contenu["i"], "n" => "", "w" => blocs, "c" => closes, "r" => 0, "a" => "" };
            envoyer(null);
            return;
        }
        var pause = lirePause(contenu["s"] as Object or Null);
        var avant = timer.courant();
        var etatAvant = avant != null ? avant.etat : null;
        var neuf = timer.recevoir(depart, nom instanceof Lang.String ? nom : "", blocs, commandes, pause);
        var c = timer.courant();
        var enregistre = estNombre(contenu["r"] as Object or Null, 1);
        // Un téléphone d'avant le partage des pauses ne dit que s'il enregistre.
        var telephone = contenu["p"] as Object or Null;
        telephone = entierEntre(telephone, ENR_AUCUN, ENR_PAUSE) ? telephone as Number : (enregistre ? ENR_COURS : ENR_AUCUN);
        if (c == null || c.departMs != depart) {
            // Un timer plus ancien que celui d'ici, ou déjà fini : le téléphone n'a pas à le redire.
            _accuse = { "t" => "ok", "i" => contenu["i"], "n" => commandes.size() / 2, "s" => pause != null ? pause : [], "p" => telephone };
            envoyer(null);
            return;
        }
        if (estNombre(contenu["k"] as Object or Null, 1)) {
            c.marquerMuscu();
        }
        _ouvrirTelephone = estNombre(contenu["e"] as Object or Null, 1) && c.actif();
        timer.telephone = telephone;
        _enregistreur.relierAuTimer();
        // Une pause ou une reprise venue du téléphone se sent au poignet : celle de l'enregistrement, ou celle du timer.
        if (!(pause != null && c.recevoirPause(pause) && _enregistreur.suivrePause()) && !neuf && c.actif() && c.etat != etatAvant) {
            _enregistreur.vibrer();
        }
        _accuse = { "t" => "ok", "i" => contenu["i"], "n" => c.commandes.size() / 2, "s" => c.pauseEnr, "p" => telephone };
        // Le téléphone enregistre : la session démarre ici aussi, une fois par timer ; en pause, elle attend sa reprise. Jamais
        // pour un timer de muscu choisi ici, qu'un téléphone d'avant prend pour un fractionné.
        if (enregistre && !c.muscu && telephone != ENR_PAUSE && c.actif() && _sessionDe != depart) {
            _sessionDe = depart;
            if (_enregistreur.etat == AVANT_DEPART) {
                _enregistreur.demarrerAvecLeTelephone(lireFiche(contenu["a"] as Object or Null));
                neuf = true;
            }
        }
        if (neuf) {
            (Application.getApp() as TrackerApp).montrerTimer();
        }
        envoyer(null);
        WatchUi.requestUpdate();
    }

    // L'enregistrement du téléphone, sans timer. Il part : la session part ici aussi. Une session court déjà ici : la même
    // sortie se suit, pauses comprises, une autre vit sa vie. Sa fin ne termine jamais rien ici.
    hidden function recevoirDepart(contenu as Dictionary) as Void {
        var ms = lireInstant(contenu["i"] as Object or Null);
        var envoi = lireInstant(contenu["d"] as Object or Null);
        var pause = lirePause(contenu["s"] as Object or Null);
        var recue = contenu["p"] as Object or Null;
        if (ms == null || envoi == null || pause == null || !entierEntre(recue, ENR_AUCUN, ENR_PAUSE)) {
            return;
        }
        var phase = recue as Number;
        var maintenant = _enregistreur.maintenantMs();
        if (!messageFrais(envoi, maintenant)) {
            return;
        }
        var depart = _enregistreur.depart;
        var accuse = { "t" => "ek", "i" => contenu["i"], "p" => phase, "s" => pause } as Dictionary;
        var redire = false;
        if (_enregistreur.parLeTimer()) {
            accuse.put("s", depart.departMs == ms ? depart.pause : []);
        } else if (_enregistreur.etat == AVANT_DEPART) {
            // En pause, le téléphone attend sa reprise, et la session d'ici avec lui.
            var fiche = lireFiche(contenu["a"] as Object or Null);
            if (phase == ENR_COURS && fiche != null && depart.peutPartir(ms, maintenant)) {
                _enregistreur.demarrerSansTimer(fiche, ms, pause);
                (Application.getApp() as TrackerApp).montrerSession();
                // Un timer courait ici : la session lui est liée, c'est lui qui la dira.
                redire = !_enregistreur.parLeTimer();
            }
        } else if (depart.lier(ms, phase, maintenant)) {
            if (depart.noterTelephone(phase, estNombre(contenu["e"] as Object or Null, 1), System.getTimer())) {
                _enregistreur.vibrer();
            }
            if (depart.recevoirPause(pause, ms)) {
                _enregistreur.suivrePause();
            }
            if (!depart.entendre(ms, pause)) {
                depart.redire();
                redire = true;
            }
        }
        _accuseDepart = redire ? null : accuse;
        envoyer(null);
        WatchUi.requestUpdate();
    }
}

// Un instant d'un message, en millisecondes depuis 1970, tel que lireInstant le relit.
function ecrireInstant(ms as Long) as Array<Number> {
    return [(ms / 1000).toNumber(), (ms % 1000).toNumber()] as Array<Number>;
}

// Un instant d'un message, [secondes depuis 1970, millisecondes], en millisecondes ; null s'il n'est pas valable.
function lireInstant(valeur as Object or Null) as Long or Null {
    return valeur instanceof Lang.Array && valeur.size() == 2 && entierEntre(valeur[0] as Object or Null, 1, 0x7FFFFFFF) && entierEntre(valeur[1] as Object or Null, 0, 999)
        ? (valeur[0] as Number).toLong() * 1000 + (valeur[1] as Number) : null;
}
