import Toybox.Activity;
import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Ce que l'on choisit à l'ouverture, et ce qui en dépend : une seule table (activiteDeCode), lue partout ; aucun
// comportement n'est décidé ailleurs par le nom d'une activité. Deux niveaux : les cinq familles de Tracker, puis, sous
// chacune, les activités de l'utilisateur que le téléphone a envoyées (activitesRecues, retenirActivites), avec leur nom
// et leur couleur ; vide tant qu'aucune liaison ne la remplit.
// Sans elles, on choisit la famille seule, et l'activité précise se choisit ensuite dans Tracker.

// Clé de la mémoire de l'application où est gardé le code du dernier choix utilisé, une famille ou une activité.
const CLE_DERNIERE_ACTIVITE = "derniereActivite";
// Clés de l'identifiant de cette activité quand elle vient du téléphone, et de la liste reçue de lui.
const CLE_DERNIER_ID = "dernierId";
const CLE_ACTIVITES = "activitesRecues";

// Codes des familles, écrits dans le fichier de la session comme ceux des activités (Activite.code) : chacun le premier
// de la plage où se rangeront les activités de sa famille (familleDeCode). La voile et le surf ont aussi les codes 1 à 8,
// ceux des activités de Gtracker.
const FAMILLE_VOILE = 9;
const FAMILLE_A_PIED = 20;
const FAMILLE_VELO = 40;
const FAMILLE_SURF = 60;
const FAMILLE_ENTRAINEMENT = 80;
// Les familles, dans l'ordre de la liste ; la première est celle par défaut.
const FAMILLES = [FAMILLE_VOILE, FAMILLE_A_PIED, FAMILLE_VELO, FAMILLE_SURF, FAMILLE_ENTRAINEMENT] as Array<Number>;

// Fractionné à vélo : le seul code d'activité de l'entraînement, dont la famille est rangée en course.
const CODE_FRACTIONNE_VELO = 81;
// Bateau : une voile, sous son propre code pour que Tracker en choisisse le calcul.
const CODE_BATEAU = 10;

// Les activités reçues du téléphone ont, dans l'application seulement, un code à partir de celui-ci, dans l'ordre de la
// liste ; le fichier porte le code de leur sorte (Activite.codeFit) et leur identifiant.
const CODE_RECUES = 1000;
// Activités reçues, au plus.
const RECUES_MAX = 30;
// La ligne « Timer » de la liste d'Entraînement (Ouverture.liste) : elle ouvre les timers de muscu, qui n'enregistrent
// rien. Ce n'est pas une activité : Enregistreur.activite ne prend jamais ce code, hors de la plage des reçues.
const LIGNE_TIMER = 2 * CODE_RECUES;

// Les couleurs des familles, celles du téléphone en thème sombre (FAMILY_SHADES_DARK, src/core/activities.ts), dans
// l'ordre de FAMILLES ; elles portent du texte blanc. Une activité reçue a la sienne.
const COULEURS_FAMILLES = [0x2F6FD6, 0xD93636, 0x34823C, 0x627386, 0xC25700] as Array<Number>;

// Un choix de l'ouverture : une famille, ou une activité d'une famille.
class Activite {
    // Code écrit dans le champ « activite » du fichier de la session pour que Tracker la reconnaisse ; fixé une fois pour
    // toutes, jamais réemployé pour une autre activité, même retirée.
    var code as Number;
    // Nom affiché, traduit, qui nomme aussi la session dans la montre et dans Garmin Connect.
    var nom as ResourceId;
    // Activité de Garmin sous laquelle la session est rangée (sportGarmin).
    var rangement as Symbol;
    // La direction que saisit l'activité : :vent, :vagues (d'où viennent les vagues), :vaguesAuMenu (les vagues, saisies
    // par le menu seulement, sans boussole à l'ouverture ni « sans vagues » sur « Prêt » tant qu'elles sont inconnues)
    // ou :aucune. La direction saisie (boussole, ligne de « Prêt », lignes du menu, champ du fichier) se lit ici, par
    // saisitDirection, boussoleALOuverture et texte ; ce qui ne vaut que pour le vent (écran « VMG », bords, VMG), par
    // avecVent.
    var saisie as Symbol;
    // Le logo ne figure pas ici : il se lit par le code du fichier (logoDe, EcranCouleur.mc).

    // Code écrit dans le fichier : le sien, sauf pour une activité reçue du téléphone, celui de sa sorte.
    var codeFit as Number;
    // Couleur, 0xRRVVBB, la même qu'au téléphone.
    var couleur as Number;
    // Nom et identifiant d'une activité reçue du téléphone ; null pour les autres.
    var nomRecu as String or Null = null;
    var id as String or Null = null;

    function initialize(code as Number, nom as ResourceId, rangement as Symbol, saisie as Symbol) {
        self.code = code;
        self.nom = nom;
        self.rangement = rangement;
        self.saisie = saisie;
        codeFit = code;
        couleur = COULEURS_FAMILLES[FAMILLES.indexOf(familleDeCode(code))];
    }

    // Le nom à montrer, qui nomme aussi la session dans la montre et dans Garmin Connect.
    function nomAffiche() as String {
        var recu = nomRecu;
        return recu != null ? recu : WatchUi.loadResource(nom) as String;
    }

    // Vrai pour une activité de vent : écran « VMG », bords et VMG calculés.
    function avecVent() as Boolean {
        return saisie == :vent;
    }

    // Vrai pour une activité qui saisit une direction (le vent ou les vagues) : direction au menu et dans le fichier,
    // et sur « Prêt » quand elle est connue.
    function saisitDirection() as Boolean {
        return saisie != :aucune;
    }

    // Vrai pour une activité dont la boussole s'ouvre après le choix : « Prêt » porte alors sa direction, ou « sans
    // vent », « sans vagues ».
    function boussoleALOuverture() as Boolean {
        return saisie == :vent || saisie == :vagues;
    }

    // Vrai pour une activité dont la vitesse se lit en nœuds (sur l'eau), faux en km/h (à terre).
    function enNoeuds() as Boolean {
        return saisitDirection();
    }

    // Un texte de la direction que saisit l'activité, celui du vent ou celui des vagues ; le seul endroit qui choisit
    // entre les deux.
    function texte(quoi as TexteDeSaisie) as ResourceId {
        var textes = (saisie == :vent
            ? [Rez.Strings.MenuVent, Rez.Strings.OrientationVent, Rez.Strings.SansVent, Rez.Strings.LibelleVent, Rez.Strings.VentInconnu, Rez.Strings.EffacerVent]
            : [Rez.Strings.MenuVagues, Rez.Strings.OrientationVagues, Rez.Strings.SansVagues, Rez.Strings.LibelleVagues, Rez.Strings.SansVagues, Rez.Strings.EffacerVagues]) as Array<ResourceId>;
        return textes[quoi as Number];
    }
}

// Les textes de la direction saisie, dans l'ordre des tableaux d'Activite.texte (exemples du vent).
enum TexteDeSaisie {
    // « Vent » : ligne du menu.
    TEXTE_NOM,
    // « orientation VENT » (la direction d'où il vient) : sous le nom de l'activité à la boussole de l'ouverture, en
    // titre à celle du menu.
    TEXTE_PRECISION,
    // « sans vent » : le bouton du bas à droite de la boussole de l'ouverture, et « Prêt » sans direction connue.
    TEXTE_SANS,
    // « vent » : au-dessus de la direction, sur « Prêt ».
    TEXTE_LIBELLE,
    // « vent inconnu » : sous-libellé de la ligne du menu (« sans vagues » pour les vagues).
    TEXTE_INCONNU,
    // « Effacer le vent » : ligne du menu.
    TEXTE_EFFACER
}

// La table : la famille ou l'activité d'un code, faite à la demande, aucune n'étant gardée en mémoire hors de celle
// choisie (Enregistreur.activiteCourante). D'abord les cinq familles ; la voile saisit le vent et le surf les vagues à la
// boussole de l'ouverture, les autres rien. Puis les activités de Gtracker, que Tracker sait lire ; aucune n'est proposée
// tant que le téléphone ne l'envoie pas. Un code inconnu : comme la famille de sa plage, sous son propre code.
function activiteDeCode(code as Number) as Activite {
    switch (code) {
        case FAMILLE_VOILE:
            return new Activite(code, Rez.Strings.FamilleVoile, :voile, :vent);
        case FAMILLE_A_PIED:
            return new Activite(code, Rez.Strings.FamilleAPied, :course, :aucune);
        case FAMILLE_VELO:
            return new Activite(code, Rez.Strings.FamilleVelo, :velo, :aucune);
        case FAMILLE_SURF:
            return new Activite(code, Rez.Strings.ActiviteSurf, :surf, :vagues);
        case FAMILLE_ENTRAINEMENT:
            // Rangé en course chez Garmin : le premier entraînement de Tracker est le fractionné à pied.
            return new Activite(code, Rez.Strings.FamilleEntrainement, :course, :aucune);
        case 1:
            return new Activite(code, Rez.Strings.ActiviteWing, :planche, :vent);
        case 2:
            return new Activite(code, Rez.Strings.ActiviteKite, :kite, :vent);
        case 3:
            return new Activite(code, Rez.Strings.ActivitePlanche, :planche, :vent);
        case 4:
            return new Activite(code, Rez.Strings.ActiviteSurf, :surf, :vagues);
        case 5:
            return new Activite(code, Rez.Strings.ActivitePaddle, :paddle, :vagues);
        case 6:
            return new Activite(code, Rez.Strings.ActivitePaddleFoil, :paddle, :vagues);
        case 7:
            return new Activite(code, Rez.Strings.ActivitePumping, :surf, :vaguesAuMenu);
        case 8:
            return new Activite(code, Rez.Strings.ActiviteSurfFoil, :surf, :vagues);
        case CODE_FRACTIONNE_VELO:
            return new Activite(code, Rez.Strings.FamilleEntrainement, :velo, :aucune);
        case LIGNE_TIMER:
            // Pour la montrer seulement (EcranSport.mc) : le logo et la couleur de la famille, sous un autre nom.
            return new Activite(FAMILLE_ENTRAINEMENT, Rez.Strings.TitreTimer, :course, :aucune);
        default:
            var fiche = ficheRecue(code);
            var activite = activiteDeCode(fiche != null ? fiche[2] as Number : familleDeCode(code));
            activite.code = code;
            activite.codeFit = fiche != null ? fiche[2] as Number : code;
            if (fiche != null) {
                activite.id = fiche[0] as String;
                activite.nomRecu = fiche[1] as String;
                activite.couleur = fiche[3] as Number;
            }
            return activite;
    }
}

// La famille d'un code, le sien compris : voile 1 à 3 et 9 à 19, à pied 20 à 39, vélo 40 à 59, surf 4 à 8 et 60 à 79,
// entraînement dès 80.
function familleDeCode(code as Number) as Number {
    var fiche = ficheRecue(code);
    if (fiche != null) {
        code = fiche[2] as Number;
    }
    if (code >= FAMILLE_ENTRAINEMENT) {
        return FAMILLE_ENTRAINEMENT;
    }
    if (code >= FAMILLE_SURF || (code >= 4 && code <= 8)) {
        return FAMILLE_SURF;
    }
    if (code >= FAMILLE_VELO) {
        return FAMILLE_VELO;
    }
    return code >= FAMILLE_A_PIED ? FAMILLE_A_PIED : FAMILLE_VOILE;
}

// Le second niveau : les codes des activités de l'utilisateur, par code de famille, reçues du téléphone. Vide sans
// liaison : le choix de la famille suffit alors.
var activitesRecues as Dictionary<Number, Array<Number>> = {} as Dictionary<Number, Array<Number>>;

// Les activités reçues, dans l'ordre du téléphone, chacune [identifiant, nom, code du fichier, couleur] ; son code dans
// l'application est CODE_RECUES plus son rang.
typedef FicheRecue as Array<String or Number>;
var fichesRecues as Array<FicheRecue> = [] as Array<FicheRecue>;

// La fiche d'une activité reçue, d'après son code ; null pour un autre code.
function ficheRecue(code as Number) as FicheRecue or Null {
    var rang = code - CODE_RECUES;
    return rang >= 0 && rang < fichesRecues.size() ? fichesRecues[rang] : null;
}

// Une activité d'un message ou de la mémoire, relue ; null si elle n'est pas valable.
function lireFiche(valeur as Object or Null) as FicheRecue or Null {
    return valeur instanceof Lang.Array && valeur.size() == 4 && valeur[0] instanceof Lang.String && valeur[1] instanceof Lang.String
        && entierEntre(valeur[2] as Object or Null, 1, CODE_RECUES - 1) && entierEntre(valeur[3] as Object or Null, 0, 0xFFFFFF) ? valeur as FicheRecue : null;
}

// La liste du téléphone remplace celle d'avant ; ce qui n'y est pas valable est sauté.
function retenirActivites(valeur as Object or Null) as Void {
    fichesRecues = [] as Array<FicheRecue>;
    activitesRecues = {} as Dictionary<Number, Array<Number>>;
    if (!(valeur instanceof Lang.Array)) {
        return;
    }
    for (var i = 0; i < valeur.size(); i++) {
        var fiche = lireFiche(valeur[i] as Object or Null);
        if (fiche != null) {
            ajouterRecue(fiche);
        }
    }
}

// Le code, dans l'application, d'une activité du téléphone : celui qu'elle a déjà, sinon un neuf ; null si la liste est
// pleine.
function ajouterRecue(fiche as FicheRecue) as Number or Null {
    var connu = codeDeId(fiche[0] as String);
    if (connu != null || fichesRecues.size() >= RECUES_MAX) {
        return connu;
    }
    fichesRecues.add(fiche);
    var code = CODE_RECUES + fichesRecues.size() - 1;
    var famille = familleDeCode(code);
    var codes = activitesRecues[famille];
    if (codes == null) {
        activitesRecues[famille] = [code] as Array<Number>;
    } else {
        codes.add(code);
    }
    return code;
}

// Le code, dans l'application, de l'activité reçue de cet identifiant ; null si elle n'y est pas.
function codeDeId(id as Object or Null) as Number or Null {
    for (var i = 0; id instanceof Lang.String && i < fichesRecues.size(); i++) {
        if (id.equals(fichesRecues[i][0])) {
            return CODE_RECUES + i;
        }
    }
    return null;
}

// Au lancement : la liste gardée de la dernière liaison.
function relireActivites() as Void {
    if (Application has :Storage) {
        retenirActivites(Application.Storage.getValue(CLE_ACTIVITES) as Object or Null);
    }
}

// Les activités reçues d'une famille ; aucune sans liaison.
function activitesDe(famille as Number) as Array<Number> {
    var codes = activitesRecues[famille];
    return codes != null ? codes : [] as Array<Number>;
}

// Le rang voisin dans une liste de nombre éléments, en boucle : sens 1 le suivant, -1 le précédent.
function rangVoisin(rang as Number, sens as Number, nombre as Number) as Number {
    return ((rang + sens) % nombre + nombre) % nombre;
}

// La famille du dernier choix gardé en mémoire ; la première si la valeur manque ou n'est pas un code.
function familleDeMemoire(valeur as Object or Null) as Number {
    return valeur instanceof Lang.Number && valeur > 0 ? familleDeCode(valeur) : FAMILLES[0];
}

// L'activité de Garmin d'un rangement de la table, quand la montre la connaît : voile, course, vélo, kitesurf (sinon
// planche à voile), surf ou stand-up paddle ; l'activité générique pour une activité que la montre ne connaît pas ;
// planche à voile pour le reste (Garmin n'a pas de wing).
function sportGarmin(rangement as Symbol) as Activity.Sport {
    if (rangement == :voile) {
        return (Activity has :SPORT_SAILING) ? Activity.SPORT_SAILING : Activity.SPORT_GENERIC;
    }
    if (rangement == :course) {
        return Activity.SPORT_RUNNING;
    }
    if (rangement == :velo) {
        return Activity.SPORT_CYCLING;
    }
    if (rangement == :kite && (Activity has :SPORT_KITESURFING)) {
        return Activity.SPORT_KITESURFING;
    }
    if (rangement == :surf) {
        return (Activity has :SPORT_SURFING) ? Activity.SPORT_SURFING : Activity.SPORT_GENERIC;
    }
    if (rangement == :paddle) {
        return (Activity has :SPORT_STAND_UP_PADDLEBOARDING) ? Activity.SPORT_STAND_UP_PADDLEBOARDING : Activity.SPORT_GENERIC;
    }
    return Activity.SPORT_WINDSURFING;
}

// L'ouverture de l'application, le seul endroit qui décide de son parcours : l'écran « Sport », où l'on choisit la
// famille (:famille), puis l'une des activités reçues du téléphone pour elle (:activite, sautée sans elles) ; la
// boussole de ce que saisit ce choix d'après la table (phase :vent ou :vagues, la saisie elle-même), sautée quand il ne la
// demande pas (boussoleALOuverture) ; « Prêt » (:pret), où l'on démarre. Sans activités reçues, trois appuis quand rien
// ne change pour une famille qui passe par la boussole, deux sans. La direction validée à la boussole est retenue, « sans
// vent » ou « sans vagues » la laisse inconnue ; de « Prêt », le bouton du bas à droite revient à « Sport » tant que la
// session n'est pas partie. L'application montre l'écran de la phase (TrackerApp.suivreOuverture).
//
// La liste d'Entraînement finit par la ligne « Timer » dès que le téléphone a envoyé un timer de muscu (élément 364). Elle
// ne mène à aucune session : « OK » y ouvre la liste des timers (ouvrirMenuDesTimers, EcranTimer.mc). L'activité choisie
// reste pendant ce temps une vraie activité, celle d'où l'on vient.
class Ouverture {

    var phase as Symbol = :famille;
    // Vrai quand la sélection est sur la ligne « Timer » ; ne vaut que dans la phase :activite (surTimer).
    hidden var _surTimer as Boolean = false;
    // Vrai quand la dernière phase a été atteinte en revenant en arrière : l'écran glisse alors dans l'autre sens.
    var enArriere as Boolean = false;

    function initialize() {
    }

    // Au lancement : la liste des activités reçues de la dernière famille, la dernière utilisée au milieu, pour partir en
    // autant d'appuis que sans elles ; les familles à un appui du bas droit. Sans activités reçues, les familles.
    function commencer(enregistreur as Enregistreur) as Void {
        var codes = liste(enregistreur);
        if (codes.size() > 0) {
            ouvrirListe(enregistreur, codes);
        }
    }

    // Le second niveau de la famille choisie : ses activités reçues, puis « Timer » à l'entraînement quand il y a des
    // timers ; sans activité reçue, la famille elle-même y reste à choisir. Vide : rien à choisir de plus que la famille.
    hidden function liste(enregistreur as Enregistreur) as Array<Number> {
        var famille = familleDeCode(enregistreur.activite);
        var codes = activitesDe(famille);
        if (famille != FAMILLE_ENTRAINEMENT || enregistreur.timer.timers.size() == 0) {
            return codes;
        }
        var avecTimer = [] as Array<Number>;
        avecTimer.addAll(codes.size() > 0 ? codes : [famille] as Array<Number>);
        avecTimer.add(LIGNE_TIMER);
        return avecTimer;
    }

    // Entre dans la liste, sur la dernière activité utilisée si elle en est, sinon la première ; jamais sur « Timer », qui
    // n'est ni la première ni une activité utilisée.
    hidden function ouvrirListe(enregistreur as Enregistreur, codes as Array<Number>) as Void {
        var derniere = enregistreur.dernierChoix();
        enregistreur.activite = derniere != null && codes.indexOf(derniere) >= 0 ? derniere : codes[0];
        _surTimer = false;
        phase = :activite;
    }

    // Vrai quand « Sport » montre la ligne « Timer » choisie.
    function surTimer() as Boolean {
        return phase == :activite && _surTimer;
    }

    // Quitte la ligne « Timer », un timer lancé : l'activité redevient la dernière utilisée de la famille, celle que
    // prendrait une session démarrée ensuite.
    function quitterTimer(enregistreur as Enregistreur) as Void {
        if (surTimer()) {
            ouvrirListe(enregistreur, liste(enregistreur));
        }
    }

    // Les timers du téléphone ont changé : plus aucun, la sélection quitte leur ligne.
    function suivreTimers(enregistreur as Enregistreur) as Void {
        if (enregistreur.timer.timers.size() == 0) {
            _surTimer = false;
        }
    }

    // Les codes proposés par « Sport », dans l'ordre : les familles, ou la liste de la famille choisie.
    // Jamais vide : une liste qui n'avait que la famille et « Timer » garde la famille quand le dernier timer s'en va.
    function choix(enregistreur as Enregistreur) as Array<Number> {
        if (phase != :activite) {
            return FAMILLES;
        }
        var codes = liste(enregistreur);
        return codes.size() > 0 ? codes : [enregistreur.activite] as Array<Number>;
    }

    // Le code en évidence sur « Sport » : l'activité choisie, ou la ligne « Timer ».
    function choisi(enregistreur as Enregistreur) as Number {
        return surTimer() ? LIGNE_TIMER : enregistreur.activite;
    }

    // Boutons de gauche de « Sport » : le choix voisin, en boucle ; sans effet ailleurs, ni une fois la session partie.
    function changerSport(enregistreur as Enregistreur, sens as Number) as Void {
        if (enregistreur.etat != AVANT_DEPART || (phase != :famille && phase != :activite)) {
            return;
        }
        var codes = choix(enregistreur);
        var voisin = codes[rangVoisin(codes.indexOf(choisi(enregistreur)), sens, codes.size())];
        _surTimer = voisin == LIGNE_TIMER;
        if (!_surTimer) {
            enregistreur.activite = voisin;
        }
    }

    // « OK » de « Sport » : les activités reçues de la famille choisie, s'il y en a, la dernière utilisée en évidence ;
    // sinon la boussole de ce que saisit le choix, ou « Prêt » directement. Une direction retenue pour un choix d'avant ne
    // vaut rien ici (ni montrée, ni proposée, ni écrite) : elle est oubliée, et la boussole repart de la dernière validée
    // pour cette sorte de saisie. Sans effet sur la ligne « Timer », qui ne mène à aucune session.
    function validerSport(enregistreur as Enregistreur) as Void {
        if ((phase != :famille && phase != :activite) || surTimer()) {
            return;
        }
        enArriere = false;
        if (phase == :famille) {
            var codes = liste(enregistreur);
            if (codes.size() > 0) {
                ouvrirListe(enregistreur, codes);
                return;
            }
        }
        enregistreur.effacerDirection();
        var choisie = enregistreur.activiteCourante();
        phase = choisie.boussoleALOuverture() ? choisie.saisie : :pret;
    }

    // « OK » à la boussole : la direction est retenue.
    function valider(enregistreur as Enregistreur, degres as Number) as Void {
        enregistreur.saisirDirection(degres);
        enArriere = false;
        phase = :pret;
    }

    // « sans vent » ou « sans vagues » à la boussole : la direction reste inconnue.
    function sansDirection(enregistreur as Enregistreur) as Void {
        enregistreur.effacerDirection();
        enArriere = false;
        phase = :pret;
    }

    // Bouton du bas à droite de « Prêt » : retour à « Sport », le choix toujours en évidence. Vrai si la phase a changé ;
    // faux une fois la session partie.
    function revenirAuSport(enregistreur as Enregistreur) as Boolean {
        if (phase != :pret || enregistreur.etat != AVANT_DEPART) {
            return false;
        }
        enArriere = true;
        _surTimer = false;
        phase = FAMILLES.indexOf(enregistreur.activite) >= 0 && liste(enregistreur).indexOf(enregistreur.activite) < 0 ? :famille : :activite;
        return true;
    }

    // Bouton du bas à droite de « Sport » : des activités reçues, retour aux familles. Vrai si la phase a changé ; faux
    // aux familles, d'où ce bouton quitte l'application.
    function revenirAuxFamilles(enregistreur as Enregistreur) as Boolean {
        if (phase != :activite) {
            return false;
        }
        enregistreur.activite = familleDeCode(enregistreur.activite);
        enArriere = true;
        phase = :famille;
        return true;
    }
}
