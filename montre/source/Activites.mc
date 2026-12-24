import Toybox.Activity;
import Toybox.Lang;
import Toybox.WatchUi;

// Les activités proposées à l'ouverture, et ce qui en dépend : une seule table (activiteDIndice), lue partout ;
// aucun comportement n'est décidé ailleurs par le nom d'une activité. La première est celle par défaut.

// Clé de la mémoire de l'application où est gardée la dernière activité utilisée (son code).
const CLE_DERNIERE_ACTIVITE = "derniereActivite";
// Nombre d'activités de la table.
const NOMBRE_ACTIVITES = 8;

// Une activité de la montre.
class Activite {
    // Code de l'activité, écrit dans le champ « activite » du fichier de la session pour que Tracker la reconnaisse
    // (les mêmes que dans l'application de Gtracker, dont celle-ci est reprise) ; fixé une fois pour toutes, jamais
    // réemployé pour une autre activité, même retirée.
    var code as Number;
    // Nom affiché, traduit, qui nomme aussi la session dans la montre et dans Garmin Connect.
    var nom as ResourceId;
    // Activité de Garmin sous laquelle la session est rangée (sportGarmin) : :planche (planche à voile), :kite
    // (kitesurf), :surf (surf) ou :paddle (stand-up paddle) ; Garmin n'a pas de wing.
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

    // Vrai pour une activité dont la boussole s'ouvre après « Sport » : « Prêt » porte alors sa direction, ou « sans
    // vent », « sans vagues ».
    function boussoleALOuverture() as Boolean {
        return saisie == :vent || saisie == :vagues;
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

// La table des activités : celle d'indice i (de 0 à NOMBRE_ACTIVITES - 1), faite à la demande, aucune n'étant gardée
// en mémoire hors de l'activité choisie (Enregistreur.activiteCourante). Dans l'ordre de la liste de « Sport » : les
// trois de vent (wing, par défaut, kite, planche à voile), puis les cinq sans vent, qui saisissent les vagues, à la
// boussole de l'ouverture, ou au menu seulement pour le pumping. À chaque ligne, en commentaire,
// l'identifiant du calcul de l'application Tracker (src/core/sportProfiles.ts) qui l'analyse, les cinq sans vent par
// celui du surf, et le troisième écran prévu pour elle (pumping, sauts ; pas encore offert).
function activiteDIndice(i as Number) as Activite {
    switch (i) {
        case 1:
            // Calcul kite ; troisième écran prévu : sauts.
            return new Activite(2, Rez.Strings.ActiviteKite, :kite, :vent);
        case 2:
            // Calcul windsurf.
            return new Activite(3, Rez.Strings.ActivitePlanche, :planche, :vent);
        case 3:
            // Calcul surf.
            return new Activite(4, Rez.Strings.ActiviteSurf, :surf, :vagues);
        case 4:
            // Calcul surf.
            return new Activite(5, Rez.Strings.ActivitePaddle, :paddle, :vagues);
        case 5:
            // Calcul surf.
            return new Activite(6, Rez.Strings.ActivitePaddleFoil, :paddle, :vagues);
        case 6:
            // Calcul surf ; troisième écran prévu : pumping.
            return new Activite(7, Rez.Strings.ActivitePumping, :surf, :vaguesAuMenu);
        case 7:
            // Calcul surf.
            return new Activite(8, Rez.Strings.ActiviteSurfFoil, :surf, :vagues);
        default:
            // Calcul wingfoil ; troisième écran prévu : pumping.
            return new Activite(1, Rez.Strings.ActiviteWing, :planche, :vent);
    }
}

// L'activité voisine dans la table, en boucle : sens 1 la suivante, -1 la précédente.
function activiteVoisine(indice as Number, sens as Number, nombre as Number) as Number {
    return ((indice + sens) % nombre + nombre) % nombre;
}

// L'indice de l'activité gardée en mémoire : un nombre est son code ; un texte, l'identifiant d'un calcul de Tracker,
// désigne la première activité de ce calcul (mémoire écrite par une version qui gardait l'identifiant) : wingfoil,
// kite, windsurf et surf, rangés pour que leur place plus un soit le code de cette activité. La première activité (le
// wing) si la valeur manque ou ne désigne aucune activité de la table.
function activiteDeMemoire(valeur as Object or Null) as Number {
    if (valeur instanceof Lang.String) {
        valeur = ["wingfoil", "kite", "windsurf", "surf"].indexOf(valeur) + 1;
    }
    for (var i = 0; i < NOMBRE_ACTIVITES; i++) {
        if (activiteDIndice(i).code == valeur) {
            return i;
        }
    }
    return 0;
}

// L'activité de Garmin d'un rangement de la table, quand la montre la connaît : kitesurf (sinon planche à voile), surf
// ou stand-up paddle (sinon l'activité générique) ; planche à voile pour le reste.
function sportGarmin(rangement as Symbol) as Activity.Sport {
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

// L'ouverture de l'application, le seul endroit qui décide de son parcours : l'écran « Sport » (:sport), où l'on
// choisit l'activité ; la boussole de ce que saisit l'activité d'après la table (phase :vent ou :vagues, la saisie
// elle-même), sautée quand elle ne la demande pas à l'ouverture (boussoleALOuverture) ; « Prêt » (:pret), où l'on
// démarre. Trois appuis quand rien ne change pour une activité qui passe par la boussole, deux sans. La direction validée à la boussole est retenue, « sans vent »
// ou « sans vagues » la laisse inconnue ; de « Prêt », le bouton du bas à droite revient à « Sport » tant que la session
// n'est pas partie. L'application montre l'écran de la phase (TrackerApp.suivreOuverture).
class Ouverture {

    var phase as Symbol = :sport;

    function initialize() {
    }

    // Boutons de gauche de « Sport » : l'activité voisine, en boucle ; sans effet ailleurs.
    function changerSport(enregistreur as Enregistreur, sens as Number) as Void {
        if (phase == :sport) {
            enregistreur.changerActivite(sens);
        }
    }

    // « OK » de « Sport » : la boussole de ce que saisit l'activité choisie, ou « Prêt » directement. Une direction
    // retenue pour une activité choisie avant ne vaut rien ici (ni montrée, ni proposée, ni écrite) : elle est oubliée,
    // et la boussole repart de la dernière validée pour cette sorte de saisie.
    function validerSport(enregistreur as Enregistreur) as Void {
        if (phase != :sport) {
            return;
        }
        enregistreur.effacerDirection();
        var choisie = enregistreur.activiteCourante();
        phase = choisie.boussoleALOuverture() ? choisie.saisie : :pret;
    }

    // « OK » à la boussole : la direction est retenue.
    function valider(enregistreur as Enregistreur, degres as Number) as Void {
        enregistreur.saisirDirection(degres);
        phase = :pret;
    }

    // « sans vent » ou « sans vagues » à la boussole : la direction reste inconnue.
    function sansDirection(enregistreur as Enregistreur) as Void {
        enregistreur.effacerDirection();
        phase = :pret;
    }

    // Bouton du bas à droite de « Prêt » : retour à « Sport », l'activité choisie toujours en évidence. Vrai si la phase a
    // changé ; faux une fois la session partie.
    function revenirAuSport(enregistreur as Enregistreur) as Boolean {
        if (phase != :pret || enregistreur.etat != AVANT_DEPART) {
            return false;
        }
        phase = :sport;
        return true;
    }
}
