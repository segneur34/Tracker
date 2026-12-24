import Toybox.Activity;
import Toybox.Lang;
import Toybox.WatchUi;

// Ce que l'on choisit à l'ouverture, et ce qui en dépend : une seule table (activiteDeCode), lue partout ; aucun
// comportement n'est décidé ailleurs par le nom d'une activité. Deux niveaux : les cinq familles de Tracker, puis, sous
// chacune, les activités que le téléphone aura envoyées (activitesRecues, vide tant qu'aucune liaison ne la remplit).
// Sans elles, on choisit la famille seule, et l'activité précise se choisit ensuite dans Tracker.

// Clé de la mémoire de l'application où est gardé le code du dernier choix utilisé, une famille ou une activité.
const CLE_DERNIERE_ACTIVITE = "derniereActivite";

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
    // Le logo ne figure pas ici : il se lit par le code (logoDe, EcranCouleur.mc).

    function initialize(code as Number, nom as ResourceId, rangement as Symbol, saisie as Symbol) {
        self.code = code;
        self.nom = nom;
        self.rangement = rangement;
        self.saisie = saisie;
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
        default:
            var activite = activiteDeCode(familleDeCode(code));
            activite.code = code;
            return activite;
    }
}

// La famille d'un code, le sien compris : voile 1 à 3 et 9 à 19, à pied 20 à 39, vélo 40 à 59, surf 4 à 8 et 60 à 79,
// entraînement dès 80.
function familleDeCode(code as Number) as Number {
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

// Le second niveau : les codes des activités de l'utilisateur, par code de famille, que le téléphone enverra. Vide
// aujourd'hui, rien ne la remplit : le choix de la famille suffit alors.
var activitesRecues as Dictionary<Number, Array<Number>> = {} as Dictionary<Number, Array<Number>>;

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
class Ouverture {

    var phase as Symbol = :famille;
    // Vrai quand la dernière phase a été atteinte en revenant en arrière : l'écran glisse alors dans l'autre sens.
    var enArriere as Boolean = false;

    function initialize() {
    }

    // Les codes proposés par « Sport », dans l'ordre : les familles, ou les activités reçues de la famille choisie.
    function choix(enregistreur as Enregistreur) as Array<Number> {
        return phase == :activite ? activitesDe(familleDeCode(enregistreur.activite)) : FAMILLES;
    }

    // Boutons de gauche de « Sport » : le choix voisin, en boucle ; sans effet ailleurs.
    function changerSport(enregistreur as Enregistreur, sens as Number) as Void {
        if (phase == :famille || phase == :activite) {
            enregistreur.changerActivite(choix(enregistreur), sens);
        }
    }

    // « OK » de « Sport » : les activités reçues de la famille choisie, s'il y en a, la dernière utilisée en évidence ;
    // sinon la boussole de ce que saisit le choix, ou « Prêt » directement. Une direction retenue pour un choix d'avant ne
    // vaut rien ici (ni montrée, ni proposée, ni écrite) : elle est oubliée, et la boussole repart de la dernière validée
    // pour cette sorte de saisie.
    function validerSport(enregistreur as Enregistreur) as Void {
        if (phase != :famille && phase != :activite) {
            return;
        }
        enArriere = false;
        var recues = activitesDe(enregistreur.activite);
        if (phase == :famille && recues.size() > 0) {
            var derniere = enregistreur.dernierChoix();
            enregistreur.activite = derniere != null && recues.indexOf(derniere) >= 0 ? derniere : recues[0];
            phase = :activite;
            return;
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
        phase = FAMILLES.indexOf(enregistreur.activite) >= 0 ? :famille : :activite;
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
