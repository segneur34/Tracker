import Toybox.Lang;

// Les timers d'une session, écrits au résumé de son fichier FIT (élément 355) : pour chacun son départ, ses blocs et ses
// commandes datées, ce que la montre et le téléphone s'échangent déjà. Tracker en refait les répétitions par le même calcul
// que pour un timer du téléphone (readTimerJournal, src/recording/watchTimer.ts). Aucun tour Garmin : un tour ne se corrige
// plus une fois écrit, et rien ne dit ce qu'il devient pendant une pause.
//
// Une liste de mots de 16 bits sans signe, toujours de la même longueur, complétée par des mots absents :
//   version, timers écrits, timers omis faute de place ; puis, par timer :
//   nombre de blocs, nombre de commandes, départ en secondes depuis 1970 (mot haut, mot bas), millisecondes du départ ;
//   un bloc de séries : répétitions (1 à 99), travail, repos ; un bloc libre : 100 + le numéro de son nom, durée ;
//   une commande : son numéro × 0x4000 + le haut de son instant, puis le bas de cet instant, en millisecondes depuis le départ.
// La version change si la forme change : un Tracker qui ne la connaît pas ignore le journal.
const JOURNAL_VERSION = 1;
// Mots du champ : 192 octets, sur les 256 permis pour tous les champs du résumé (activite, activite_id, vent ou vagues : 44).
const JOURNAL_MOTS = 96;
const JOURNAL_ENTETE_MOTS = 3;
const JOURNAL_TIMER_MOTS = 5;
const JOURNAL_BLOC_LIBRE = 100;
// Valeur « absente » d'un entier de 16 bits sans signe d'un fichier FIT.
const JOURNAL_MOT_ABSENT = 0xFFFF;
// Dernier instant qu'une commande sait écrire (30 bits), 12 jours après le départ.
const JOURNAL_INSTANT_MAX = 0x3FFFFFFF;

// Le journal de ces timers, du plus ancien au plus récent, en nbMots mots. Leur départ est à l'horloge de la montre, celle
// des points du fichier (CourseTimer.departMontreMs).
function journalDesTimers(courses as Array<CourseTimer>, nbMots as Number) as Array<Number> {
    var mots = [JOURNAL_VERSION, 0, 0] as Array<Number>;
    for (var i = 0; i < courses.size(); i++) {
        var c = courses[i];
        var blocs = motsDesBlocs(c.blocs);
        var libres = nbMots - mots.size() - JOURNAL_TIMER_MOTS - blocs.size();
        var commandes = libres < 0 ? null : motsDesCommandes(c.commandes, libres / 2);
        if (commandes == null) {
            mots[2] += 1;
            continue;
        }
        var secondes = (c.departMontreMs / 1000).toNumber();
        mots[1] += 1;
        mots.addAll([c.blocs.size(), commandes.size() / 2, (secondes >> 16) & 0xFFFF, secondes & 0xFFFF, (c.departMontreMs % 1000).toNumber()] as Array<Number>);
        mots.addAll(blocs);
        mots.addAll(commandes);
    }
    while (mots.size() < nbMots) {
        mots.add(JOURNAL_MOT_ABSENT);
    }
    return mots;
}

function motsDesBlocs(blocs as Array<Array<Number>>) as Array<Number> {
    var mots = [] as Array<Number>;
    for (var i = 0; i < blocs.size(); i++) {
        var bloc = blocs[i];
        if (bloc[0] == 1) {
            mots.addAll([bloc[1], bloc[2], bloc[3]] as Array<Number>);
        } else {
            mots.addAll([JOURNAL_BLOC_LIBRE + bloc[1], bloc[2]] as Array<Number>);
        }
    }
    return mots;
}

// Les commandes en deux mots chacune, au plus place commandes ; null si aucune ne tient alors qu'il y en a. La première qui
// ne tient pas devient « arrêter » à son instant : les répétitions s'arrêtent là, plutôt que d'en déduire de fausses.
function motsDesCommandes(commandes as Array<Number>, place as Number) as Array<Number> or Null {
    var nombre = commandes.size() / 2;
    if (nombre > 0 && place == 0) {
        return null;
    }
    var mots = [] as Array<Number>;
    for (var i = 0; i < nombre && i < place; i++) {
        var commande = commandes[2 * i];
        var instant = commandes[2 * i + 1];
        var derniere = instant > JOURNAL_INSTANT_MAX || (i == place - 1 && nombre > place);
        if (derniere) {
            commande = CMD_ARRETER;
            instant = instant > JOURNAL_INSTANT_MAX ? JOURNAL_INSTANT_MAX : instant;
        }
        mots.addAll([commande * 0x4000 + (instant >> 16), instant & 0xFFFF] as Array<Number>);
        if (derniere) {
            break;
        }
    }
    return mots;
}
