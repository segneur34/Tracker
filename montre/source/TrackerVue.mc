import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Un écran de données qu'on fait défiler aux boutons de gauche : il dessine tout l'écran de la montre.
class Ecran {
    function initialize() {
    }

    // Nom de l'écran pour le code (:vitesse, :vent, :pumping), hérité des premiers noms : :vitesse est l'écran
    // « Général », :vent l'écran « VMG ».
    function nom() as Symbol {
        return :aucun;
    }

    function dessiner(dc as Dc, enregistreur as Enregistreur, palette as Palette) as Void {
    }
}

// Les écrans de données offerts pour une activité, dans l'ordre où on les fait défiler : le seul endroit qui en décide.
// « Général » pour toutes ; « VMG » en plus pour une activité de vent (Activite.avecVent). Un écran dont le calcul
// n'existe pas encore n'est offert que dans les constructions de mise au point (ecransEnPreparation), où la
// démonstration le nourrit ; quand son calcul arrive, sa ligne passe ici, et l'annotation (:debug) de sa classe
// (EcransVoile.mc) s'en va.
function ecransOfferts(activite as Activite) as Array<Ecran> {
    var ecrans = [new EcranVitesse()] as Array<Ecran>;
    if (activite.avecVent()) {
        ecrans.add(new EcranVent());
        ecrans.addAll(ecransEnPreparation());
    }
    return ecrans;
}

// Construction pour la montre : aucun écran en préparation.
(:release)
function ecransEnPreparation() as Array<Ecran> {
    return [] as Array<Ecran>;
}

// Constructions de mise au point : l'écran « Pumping », en apparence seulement, pour une activité de vent.
(:debug)
function ecransEnPreparation() as Array<Ecran> {
    return [new EcranPumping()] as Array<Ecran>;
}

// La vue de l'application : l'écran d'avant le départ tant qu'aucune session n'est commencée, puis les écrans de
// données, un à la fois, qu'on fait défiler en boucle. Le dessin se fait par le code, sans disposition en XML : la
// taille de l'écran est lue à chaque dessin.
class TrackerVue extends WatchUi.View {

    hidden var _enregistreur as Enregistreur;
    // Les écrans offerts pour l'activité d'indice _ecransDe (-1 : pas encore faits) ; refaits quand l'activité choisie
    // sur « Sport » change, au plus une fois par choix, jamais en session.
    hidden var _ecrans as Array<Ecran> = [] as Array<Ecran>;
    hidden var _ecransDe as Number = -1;
    hidden var _avantDepart as EcranAvantDepart;
    hidden var _palette as Palette;
    hidden var _indice as Number = 0;

    function initialize(enregistreur as Enregistreur) {
        View.initialize();
        _enregistreur = enregistreur;
        _avantDepart = new EcranAvantDepart();
        _palette = new Palette();
    }

    // Les écrans offerts pour l'activité choisie (ecransOfferts), le premier montré quand ils sont refaits.
    hidden function ecrans() as Array<Ecran> {
        var activite = _enregistreur.activite;
        if (activite != _ecransDe) {
            _ecrans = ecransOfferts(_enregistreur.activiteCourante());
            _ecransDe = activite;
            _indice = 0;
        }
        return _ecrans;
    }

    // Couleurs et polices de la montre, communes aux vues de l'application (saisie du vent).
    function palette() as Palette {
        return _palette;
    }

    function onUpdate(dc as Dc) as Void {
        if (_enregistreur.etat == AVANT_DEPART) {
            _avantDepart.dessiner(dc, _enregistreur, _palette);
        } else {
            var liste = ecrans();
            var nombre = liste.size();
            liste[_indice].dessiner(dc, _enregistreur, _palette);
            // Au bord gauche, à mi-hauteur, à côté du bouton du milieu, qui change d'écran avec celui du bas : un petit
            // rond par écran offert, de haut en bas dans l'ordre où on les fait défiler, plein pour l'écran montré, un
            // cercle pour les autres ; rien pour un seul écran. À l'encre de l'écran, par-dessus lui, en session comme en
            // pause et GPS perdu. La place est celle qui reste à gauche des grands chiffres de « VMG », les plus à gauche
            // (un 2 en tête commence à 8,5 à 11 % de la largeur) : à mi-chemin entre eux et l'anneau de « VMG » (95 % du
            // rayon, trait de 3 pixels).
            if (nombre > 1) {
                var w = dc.getWidth();
                var r = w / 75;
                var x = w * 3 / 100 + 11;
                var pas = 3 * r + 2;
                var y = dc.getHeight() / 2 - (nombre - 1) * pas / 2;
                _palette.prendreEncre(dc);
                for (var i = 0; i < nombre; i++) {
                    if (i == _indice) {
                        dc.fillCircle(x, y, r);
                    } else {
                        dc.drawCircle(x, y, r);
                    }
                    y += pas;
                }
            }
        }
    }

    // Écran suivant, puis retour au premier.
    function ecranSuivant() as Void {
        var nombre = ecrans().size();
        _indice = (_indice + 1) % nombre;
        WatchUi.requestUpdate();
    }

    // Écran précédent, puis retour au dernier.
    function ecranPrecedent() as Void {
        var nombre = ecrans().size();
        _indice = (_indice + nombre - 1) % nombre;
        WatchUi.requestUpdate();
    }

    // Montre l'écran de ce nom s'il est offert ; sinon rien ne change.
    function montrer(nom as Symbol) as Void {
        var liste = ecrans();
        for (var i = 0; i < liste.size(); i++) {
            if (liste[i].nom() == nom) {
                _indice = i;
                WatchUi.requestUpdate();
                return;
            }
        }
    }
}
