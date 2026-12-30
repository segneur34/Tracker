import Toybox.Lang;

// Le timer d'une séance de fractionné : calculs purs, les mêmes que ceux du téléphone (src/recording/intervalTimer.ts).
// Une séance est une liste de blocs ; un timer lancé (Course) est une séance, l'instant de son départ et ses commandes
// datées. Tout s'en déduit à tout instant : la montre et le téléphone s'échangent ces trois choses, jamais le décompte,
// et comptent chacun de leur côté, liaison coupée comprise.
//
// Un bloc est un tableau de nombres, tel que le téléphone l'envoie : [1, répétitions, travail, repos] pour des séries,
// [0, nom, durée] pour un bloc libre (échauffement, récupération, retour au calme), durées en secondes. Pas de repos après
// la dernière répétition d'un bloc.

// Compte à rebours du départ, en millisecondes (INTERVAL_LEAD_IN_S du téléphone).
const TIMER_DEPART_MS = 3000;
// Durée au-delà de laquelle une séance reçue est refusée, en secondes : les temps du timer tiennent en 32 bits.
const TIMER_DUREE_MAX_S = 1000000;
// Blocs d'une séance et commandes d'un timer, au plus.
const TIMER_BLOCS_MAX = 20;
const TIMER_COMMANDES_MAX = 200;

// Commandes du timer, par leur numéro dans les messages.
enum CommandeTimer {
    CMD_PAUSE,
    CMD_REPRENDRE,
    CMD_PASSER,
    CMD_ARRETER
}

// L'enregistrement d'un appareil, tel qu'un message le dit : aucun, en cours, en pause demandée à la main.
enum EtatEnregistrement {
    ENR_AUCUN,
    ENR_COURS,
    ENR_PAUSE
}

// Sortes de phases.
enum SortePhase {
    PHASE_DEPART,
    PHASE_TRAVAIL,
    PHASE_REPOS,
    PHASE_LIBRE
}

// États du timer.
enum EtatTimer {
    TIMER_COURT,
    TIMER_PAUSE,
    TIMER_FINI,
    TIMER_ARRETE
}

// Une phase de la séance : sa sorte, sa répétition (1 à sur), son bloc de séries (1 à series), le nom d'un bloc libre
// (son numéro), et ses bornes en temps de séance, en millisecondes.
class PhaseTimer {
    var sorte as SortePhase;
    var rep as Number = 1;
    var sur as Number = 1;
    var serie as Number = 0;
    var series as Number = 0;
    var libre as Number = 0;
    var debutMs as Number;
    var finMs as Number;

    function initialize(sorte as SortePhase, debutMs as Number, finMs as Number) {
        self.sorte = sorte;
        self.debutMs = debutMs;
        self.finMs = finMs;
    }
}

// Un nombre entier dans [mini, maxi] : ce qui arrive d'un message n'est jamais cru sur parole.
function entierEntre(valeur as Object or Null, mini as Number, maxi as Number) as Boolean {
    return valeur instanceof Lang.Number && valeur >= mini && valeur <= maxi;
}

// Vrai si une valeur reçue est ce nombre.
function estNombre(valeur as Object or Null, attendu as Number) as Boolean {
    return entierEntre(valeur, attendu, attendu);
}

// Les blocs d'une séance reçue, relus ; null si elle n'est pas valable.
function lireBlocs(valeur as Object or Null) as Array<Array<Number>> or Null {
    if (!(valeur instanceof Lang.Array) || valeur.size() == 0 || valeur.size() > TIMER_BLOCS_MAX) {
        return null;
    }
    var blocs = [] as Array<Array<Number>>;
    var series = 0;
    var totalS = 0;
    for (var i = 0; i < valeur.size(); i++) {
        var bloc = valeur[i] as Object or Null;
        if (!(bloc instanceof Lang.Array)) {
            return null;
        }
        if (bloc.size() == 4 && estNombre(bloc[0] as Object or Null, 1) && entierEntre(bloc[1] as Object or Null, 1, 99) && entierEntre(bloc[2] as Object or Null, 1, 3600) && entierEntre(bloc[3] as Object or Null, 0, 3600)) {
            series += 1;
        } else if (!(bloc.size() == 3 && estNombre(bloc[0] as Object or Null, 0) && entierEntre(bloc[1] as Object or Null, 0, 9) && entierEntre(bloc[2] as Object or Null, 1, 3600))) {
            return null;
        }
        var lu = bloc as Array<Number>;
        totalS += dureeBloc(lu) / 1000;
        blocs.add(lu);
    }
    return series > 0 && totalS <= TIMER_DUREE_MAX_S ? blocs : null;
}

// Durée d'un bloc, en millisecondes.
function dureeBloc(bloc as Array<Number>) as Number {
    return (bloc[0] == 1 ? bloc[1] * bloc[2] + (bloc[1] - 1) * bloc[3] : bloc[2]) * 1000;
}

// Durée de la séance, départ compris, en millisecondes.
function dureeSeance(blocs as Array<Array<Number>>) as Number {
    var total = TIMER_DEPART_MS;
    for (var i = 0; i < blocs.size(); i++) {
        total += dureeBloc(blocs[i]);
    }
    return total;
}

// La phase en cours au temps de séance ecouleMs ; null à la fin de la séance et après.
function phaseA(blocs as Array<Array<Number>>, ecouleMs as Number) as PhaseTimer or Null {
    if (ecouleMs < TIMER_DEPART_MS) {
        return new PhaseTimer(PHASE_DEPART, 0, TIMER_DEPART_MS);
    }
    var series = 0;
    for (var i = 0; i < blocs.size(); i++) {
        series += blocs[i][0];
    }
    var debut = TIMER_DEPART_MS;
    var serie = 0;
    for (var i = 0; i < blocs.size(); i++) {
        var bloc = blocs[i];
        serie += bloc[0];
        var duree = dureeBloc(bloc);
        if (ecouleMs >= debut + duree) {
            debut += duree;
            continue;
        }
        if (bloc[0] == 0) {
            var libre = new PhaseTimer(PHASE_LIBRE, debut, debut + duree);
            libre.libre = bloc[1];
            return libre;
        }
        var travail = bloc[2] * 1000;
        var cycle = travail + bloc[3] * 1000;
        var rang = (ecouleMs - debut) / cycle;
        var debutCycle = debut + rang * cycle;
        var phase = ecouleMs < debutCycle + travail
            ? new PhaseTimer(PHASE_TRAVAIL, debutCycle, debutCycle + travail)
            : new PhaseTimer(PHASE_REPOS, debutCycle + travail, debutCycle + cycle);
        phase.rep = rang + 1;
        phase.sur = bloc[1];
        phase.serie = serie;
        phase.series = series;
        return phase;
    }
    return null;
}

// Le dernier travail fini au temps de séance ecouleMs ; null avant la fin du premier.
function dernierTravail(blocs as Array<Array<Number>>, ecouleMs as Number) as PhaseTimer or Null {
    var dernier = null as PhaseTimer or Null;
    var debut = TIMER_DEPART_MS;
    for (var i = 0; i < blocs.size(); i++) {
        var bloc = blocs[i];
        if (bloc[0] == 1) {
            var travail = bloc[2] * 1000;
            if (ecouleMs < debut + travail) {
                break;
            }
            var cycle = travail + bloc[3] * 1000;
            var rang = (ecouleMs - debut - travail) / cycle;
            if (rang >= bloc[1]) {
                rang = bloc[1] - 1;
            }
            dernier = new PhaseTimer(PHASE_TRAVAIL, debut + rang * cycle, debut + rang * cycle + travail);
        }
        debut += dureeBloc(bloc);
    }
    return dernier;
}

// Un timer lancé. Les instants des commandes sont en millisecondes depuis le départ, dans l'ordre.
class CourseTimer {

    // Le départ, en millisecondes depuis 1970, à l'horloge du téléphone : il identifie le timer des deux côtés.
    var departMs as Long;
    var nom as String;
    var blocs as Array<Array<Number>>;
    // Les commandes, deux nombres chacune : la commande, puis son instant.
    var commandes as Array<Number> = [] as Array<Number>;
    // La dernière pause (CMD_PAUSE) ou reprise (CMD_REPRENDRE) de l'enregistrement demandée à la main, ici ou au
    // téléphone, pendant ce timer, et son instant ; vide sans aucune. Le timer n'y est pour rien : ses pauses à lui sont
    // dans ses commandes. La plus récente fait foi, les précédentes ne servent plus.
    var pauseEnr as Array<Number> = [] as Array<Number>;

    // Le départ à l'horloge de la montre, celle des points de son fichier (SuiviTimer.pourLeJournal).
    var departMontreMs as Long;
    // Faux pour un timer qui n'a rien à voir avec la trace de la session : une séance « Timer » (muscu), ou un timer déjà
    // fini à son départ.
    var auJournal as Boolean = true;
    // Vrai pour une séance « Timer » (muscu), du téléphone ou choisie ici : rien ne s'enregistre avec elle, nulle part.
    var muscu as Boolean = false;

    // Temps de séance écoulé et état, au dernier calcul (calculer).
    var ecouleMs as Number = 0;
    var etat as EtatTimer = TIMER_COURT;
    // Le dernier travail écourté par « Passer », au dernier calcul : son début en temps de séance (-1 : aucun) et ce qui en a
    // été fait.
    hidden var _passeDebutMs as Number = -1;
    hidden var _passeFaitMs as Number = 0;

    function initialize(departMs as Long, nom as String, blocs as Array<Array<Number>>) {
        self.departMs = departMs;
        departMontreMs = departMs;
        self.nom = nom;
        self.blocs = blocs;
    }

    function marquerMuscu() as Void {
        muscu = true;
        auJournal = false;
    }

    // Le timer à instantMs après son départ : il avance à l'horloge, sauf en pause ; « passer » finit la phase en cours.
    function calculer(instantMs as Number) as Void {
        var total = dureeSeance(blocs);
        var ecoule = 0;
        var t = 0;
        var enMarche = true;
        _passeDebutMs = -1;
        for (var i = 0; i + 1 < commandes.size(); i += 2) {
            var quand = commandes[i + 1];
            if (quand > instantMs) {
                break;
            }
            if (enMarche && quand > t) {
                ecoule += quand - t;
            }
            if (quand > t) {
                t = quand;
            }
            if (ecoule >= total) {
                break;
            }
            var commande = commandes[i];
            if (commande == CMD_PAUSE) {
                enMarche = false;
            } else if (commande == CMD_REPRENDRE) {
                enMarche = true;
            } else if (commande == CMD_PASSER) {
                var phase = phaseA(blocs, ecoule);
                if (phase != null && phase.sorte == PHASE_TRAVAIL) {
                    _passeDebutMs = phase.debutMs;
                    _passeFaitMs = ecoule - phase.debutMs;
                }
                ecoule = phase != null ? phase.finMs : total;
            } else {
                ecouleMs = ecoule;
                etat = TIMER_ARRETE;
                return;
            }
        }
        if (enMarche && instantMs > t) {
            ecoule += instantMs - t;
        }
        ecouleMs = ecoule < total ? ecoule : total;
        etat = ecoule >= total ? TIMER_FINI : (enMarche ? TIMER_COURT : TIMER_PAUSE);
    }

    // Le temps vraiment passé dans un travail fini, en millisecondes, au dernier calcul : moins que prévu après « Passer ».
    function travailFaitMs(phase as PhaseTimer) as Number {
        return phase.debutMs == _passeDebutMs ? _passeFaitMs : phase.finMs - phase.debutMs;
    }

    // Vrai tant que le timer court ou attend en pause, au dernier calcul.
    function actif() as Boolean {
        return etat == TIMER_COURT || etat == TIMER_PAUSE;
    }

    // Une commande à instantMs, si elle a un sens dans l'état du moment ; vrai si elle est prise.
    function commander(commande as CommandeTimer, instantMs as Number) as Boolean {
        calculer(instantMs);
        var permise = actif() && (commande == CMD_PASSER || commande == CMD_ARRETER
            || commande == (etat == TIMER_COURT ? CMD_PAUSE : CMD_REPRENDRE));
        if (permise) {
            permise = fusionner([commande, instantMs] as Array<Number>);
            calculer(instantMs);
        }
        return permise;
    }

    // Ajoute les commandes reçues que ce timer n'a pas, chacune à sa place dans le temps ; vrai si l'une était neuve.
    function fusionner(recues as Array<Number>) as Boolean {
        var neuve = false;
        for (var i = 0; i + 1 < recues.size() && commandes.size() < 2 * TIMER_COMMANDES_MAX; i += 2) {
            var rang = 0;
            var connue = false;
            while (rang < commandes.size() && commandes[rang + 1] <= recues[i + 1]) {
                connue = connue || (commandes[rang] == recues[i] && commandes[rang + 1] == recues[i + 1]);
                rang += 2;
            }
            if (connue) {
                continue;
            }
            var suite = commandes.slice(rang, null);
            commandes = commandes.slice(0, rang);
            commandes.add(recues[i]);
            commandes.add(recues[i + 1]);
            commandes.addAll(suite);
            neuve = true;
        }
        return neuve;
    }

    // Une pause ou une reprise de l'enregistrement faite ici, toujours après la dernière connue : l'horloge du téléphone
    // peut avancer d'une seconde sur celle de la montre.
    function noterPause(commande as CommandeTimer, instantMs as Number) as Void {
        pauseEnr = pauseApres(pauseEnr, commande, instantMs);
    }

    // Celle que dit le téléphone ; vrai si elle est plus récente que celle d'ici : elle seule est alors à suivre.
    function recevoirPause(recue as Array<Number>) as Boolean {
        if (!pausePlusRecente(recue, pauseEnr)) {
            return false;
        }
        pauseEnr = recue;
        return true;
    }
}

// Une pause ou une reprise à instantMs, datée après la dernière connue.
function pauseApres(derniere as Array<Number>, commande as CommandeTimer, instantMs as Number) as Array<Number> {
    return [commande, derniere.size() == 2 && derniere[1] >= instantMs ? derniere[1] + 1 : instantMs] as Array<Number>;
}

// Vrai si la pause ou la reprise a est plus récente que b (vides : aucune) ; à date égale, la reprise l'emporte, des deux
// côtés (isNewerPause au téléphone).
function pausePlusRecente(a as Array<Number>, b as Array<Number>) as Boolean {
    return a.size() == 2 && (b.size() != 2 || a[1] > b[1] || (a[1] == b[1] && a[0] > b[0]));
}

// La dernière pause ou reprise de l'enregistrement d'un message, relue ; null d'un téléphone qui ne la partage pas.
function lirePause(valeur as Object or Null) as Array<Number> or Null {
    if (!(valeur instanceof Lang.Array) || (valeur.size() != 0 && valeur.size() != 2)) {
        return null;
    }
    if (valeur.size() == 2 && (!entierEntre(valeur[0] as Object or Null, CMD_PAUSE, CMD_REPRENDRE) || !entierEntre(valeur[1] as Object or Null, 0, 0x7FFFFFFE))) {
        return null;
    }
    return valeur as Array<Number>;
}

// Les commandes d'un message, relues ; null si elles ne sont pas valables.
function lireCommandes(valeur as Object or Null) as Array<Number> or Null {
    if (!(valeur instanceof Lang.Array) || valeur.size() % 2 != 0 || valeur.size() > 2 * TIMER_COMMANDES_MAX) {
        return null;
    }
    for (var i = 0; i < valeur.size(); i += 2) {
        if (!entierEntre(valeur[i] as Object or Null, CMD_PAUSE, CMD_ARRETER) || !entierEntre(valeur[i + 1] as Object or Null, 0, 0x7FFFFFFF)) {
            return null;
        }
    }
    return valeur as Array<Number>;
}

// Un temps restant en « m:ss », « h:mm:ss » au-delà d'une heure, arrondi à la seconde supérieure comme au téléphone.
function formaterReste(ms as Number) as String {
    var s = ms <= 0 ? 0 : (ms + 999) / 1000;
    if (s >= 3600) {
        return (s / 3600).toString() + ":" + (s / 60 % 60).format("%02d") + ":" + (s % 60).format("%02d");
    }
    return (s / 60).toString() + ":" + (s % 60).format("%02d");
}

// L'heure en millisecondes depuis 1970, à l'horloge du téléphone dès qu'il a répondu une fois. La montre ne donne son
// heure qu'à la seconde : le compteur de la montre (System.getTimer) porte les millisecondes, et chaque lecture de
// l'heure resserre l'écart entre les deux. minuteurMs : ce compteur au moment de l'appel.
class Horloge {

    // Heure = compteur + écart : l'écart retenu, et celui de la montre seule, tenu à jour même quand l'heure est celle du
    // téléphone.
    hidden var _ecartMs as Long or Null = null;
    hidden var _ecartMontreMs as Long or Null = null;
    // Aller-retour de la meilleure réponse du téléphone ; null tant que l'heure est celle de la montre.
    hidden var _allerRetourMs as Number or Null = null;

    function initialize() {
    }

    // L'heure de la montre, à la seconde (chaque seconde) ; elle ne règle plus l'heure retenue une fois celle du téléphone
    // connue.
    function lireMontre(secondes as Number, minuteurMs as Number) as Void {
        // La seconde lue est commencée depuis 0 à 999 ms : le plus grand écart vu est le plus juste. Un écart qui recule
        // de plus d'une seconde est une heure corrigée.
        var ecart = secondes.toLong() * 1000 - minuteurMs;
        var garde = _ecartMontreMs;
        if (garde == null || ecart > garde || ecart < garde - 1000) {
            _ecartMontreMs = ecart;
            if (_allerRetourMs == null) {
                _ecartMs = ecart;
            }
        }
    }

    // Un instant de l'heure retenue, à l'horloge de la montre : celle que portent les points de son fichier.
    function aLaMontre(instantMs as Long) as Long {
        var ecart = _ecartMs;
        var montre = _ecartMontreMs;
        return ecart != null && montre != null ? instantMs - ecart + montre : instantMs;
    }

    // La réponse du téléphone à une demande partie à departMs du compteur : son heure, tenue pour celle du milieu du
    // trajet ; seule la réponse la plus rapide compte.
    function lireTelephone(heureMs as Long, departMs as Number, minuteurMs as Number) as Void {
        var trajet = minuteurMs - departMs;
        var meilleur = _allerRetourMs;
        if (trajet < 0 || trajet > 4000 || (meilleur != null && trajet >= meilleur)) {
            return;
        }
        _allerRetourMs = trajet;
        _ecartMs = heureMs - departMs - trajet / 2;
    }

    function maintenant(minuteurMs as Number) as Long {
        var ecart = _ecartMs;
        return ecart != null ? ecart + minuteurMs : minuteurMs.toLong();
    }
}
