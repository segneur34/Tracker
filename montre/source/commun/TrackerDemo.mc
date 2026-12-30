import Toybox.Activity;
import Toybox.Application;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// Démonstration, pour voir les écrans avec des chiffres réalistes dans le simulateur, qui n'a ni GPS ni cardio à lui
// sans manipulation à la souris. Réservée aux constructions de mise au point : le module Demonstration est annoté
// (:debug), qu'une construction pour la montre (monkeyc -r, node montre/montre.mjs installer) écarte, comme la
// fonction de TrackerApp qui l'appelle.
//
// Le scénario est choisi à la construction : une seule des fonctions scenarioDemo ci-dessous est gardée, les autres
// étant exclues par leur annotation :scenario_<nom> (base.excludeAnnotations du jungle). Celles-ci ne portent pas
// (:debug) : la construction pour la montre garde donc la fonction de :scenario_aucun, que rien n'y appelle. Sans
// autre réglage, monkey.jungle garde :scenario_aucun, et l'application tourne sur les mesures de la montre.
// node montre/montre.mjs capture … --demo <nom> construit avec un autre scénario. La démonstration appuie sur les
// boutons par les mêmes fonctions que les vrais boutons, saisit le vent par celle du menu, et donne positions,
// vitesses, fréquence cardiaque et durée à l'Enregistreur par les mêmes entrées que la montre : les bords, le max du
// dernier bord, la VMG, l'angle au vent et l'amure sont ceux des calculs de l'application.

(:scenario_aucun)
function scenarioDemo() as Symbol {
    return :aucun;
}

// « Prêt », après la voile validée sur « Sport » et « OK » à la boussole de l'ouverture (vent du 240), GPS prêt.
(:scenario_avant)
function scenarioDemo() as Symbol {
    return :avant;
}

// L'écran « Sport », premier de l'application : les cinq familles, la voile choisie.
(:scenario_sport)
function scenarioDemo() as Symbol {
    return :sport;
}

// L'écran « Sport », la sélection descendue sur « À pied », « Vélo » ou « Entraînement » (sportsurf, plus bas, pour le
// surf), par autant d'appuis sur le bouton du bas à gauche (Demonstration.APPUIS).
(:scenario_sportpied)
function scenarioDemo() as Symbol {
    return :sportpied;
}

(:scenario_sportvelo)
function scenarioDemo() as Symbol {
    return :sportvelo;
}

(:scenario_sportentrainement)
function scenarioDemo() as Symbol {
    return :sportentrainement;
}

// « Prêt » à pied, puis le bouton du bas à droite : « Sport », « À pied » toujours choisi.
(:scenario_retour)
function scenarioDemo() as Symbol {
    return :retour;
}

// La boussole de l'ouverture, après la voile validée sur « Sport », vent du 240.
(:scenario_ouverture)
function scenarioDemo() as Symbol {
    return :ouverture;
}

// « Prêt » à pied, à vélo, en entraînement : aucune direction, sans boussole avant.
(:scenario_pied)
function scenarioDemo() as Symbol {
    return :pied;
}

(:scenario_velo)
function scenarioDemo() as Symbol {
    return :velo;
}

(:scenario_entrainement)
function scenarioDemo() as Symbol {
    return :entrainement;
}

// Session en cours à pied, vers 10 km/h, et à vélo, vers 30 km/h : « Général » seul, en km/h.
(:scenario_piedmarche)
function scenarioDemo() as Symbol {
    return :piedmarche;
}

(:scenario_velomarche)
function scenarioDemo() as Symbol {
    return :velomarche;
}

// Session en cours à pied, menu de l'application ouvert comme par les vrais boutons : sur « Retour ».
(:scenario_piedmenu)
function scenarioDemo() as Symbol {
    return :piedmenu;
}

// « Prêt » après « sans vent » à la boussole de l'ouverture.
(:scenario_sansvent)
function scenarioDemo() as Symbol {
    return :sansvent;
}

// « Prêt » pendant la recherche du GPS.
(:scenario_recherche)
function scenarioDemo() as Symbol {
    return :recherche;
}

// Session en cours : un bord au près tribord, un virement, un bord au près bâbord.
(:scenario_marche)
function scenarioDemo() as Symbol {
    return :marche;
}

// Session en pause.
(:scenario_pause)
function scenarioDemo() as Symbol {
    return :pause;
}

// Session en pause, menu ouvert par le bouton du bas à droite, sur « Enregistrer ».
(:scenario_fin)
function scenarioDemo() as Symbol {
    return :fin;
}

// Session en cours, GPS perdu : les positions continuent d'arriver, sans fix (dernière position connue).
(:scenario_perdu)
function scenarioDemo() as Symbol {
    return :perdu;
}

// Session en cours, vent inconnu (jamais saisi).
(:scenario_inconnu)
function scenarioDemo() as Symbol {
    return :inconnu;
}

// Session en cours, au portant : un bord tribord, un empannage, un bord bâbord.
(:scenario_descente)
function scenarioDemo() as Symbol {
    return :descente;
}

// Session en cours, sans pause, puis le choix « Enregistrer » du menu : l'application doit se fermer, la session
// enregistrée une seule fois (sortie du simulateur).
(:scenario_enregistrer)
function scenarioDemo() as Symbol {
    return :enregistrer;
}

// Session en cours, au près à grande vitesse : la VMG la plus large.
(:scenario_rapide)
function scenarioDemo() as Symbol {
    return :rapide;
}

// Session en cours, menu de l'application ouvert (appui long du milieu à gauche).
(:scenario_menu)
function scenarioDemo() as Symbol {
    return :menu;
}

// Session en cours, saisie du vent ouverte, vent du 240 : la boussole simulée met le haut de la montre au nord.
(:scenario_saisie)
function scenarioDemo() as Symbol {
    return :saisie;
}

// La même, la montre tournée : son haut pointe au 70.
(:scenario_saisie70)
function scenarioDemo() as Symbol {
    return :saisie70;
}

// La même, la montre tournée : son haut pointe au 200.
(:scenario_saisie200)
function scenarioDemo() as Symbol {
    return :saisie200;
}

// Saisie du vent ouverte, vent du 20, la montre tournée au 70.
(:scenario_saisie20)
function scenarioDemo() as Symbol {
    return :saisie20;
}

// Saisie du vent ouverte, vent du 240, puis le bouton du milieu à gauche tenu trois secondes, par les fonctions
// qu'appellent l'enfoncement et le relâchement : la valeur a défilé.
(:scenario_tenue)
function scenarioDemo() as Symbol {
    return :tenue;
}

// Session en cours à pied, vers 1,5 m/s, au près : la VMG s'affiche aussi à cette allure.
(:scenario_apied)
function scenarioDemo() as Symbol {
    return :apied;
}

// Saisie du vent ouverte, vent du 240, sans boussole : le nord reste en haut.
(:scenario_saisiefixe)
function scenarioDemo() as Symbol {
    return :saisiefixe;
}

// Session en cours, puis « Enregistrer » au menu, que la montre refuse (refus simulé une fois) : l'application reste
// ouverte, la session en pause, et le dit ; sa fermeture enregistre la session.
(:scenario_refus)
function scenarioDemo() as Symbol {
    return :refus;
}

// « Prêt », menu de l'application ouvert, sur « Quitter », sous le vent.
(:scenario_menupret)
function scenarioDemo() as Symbol {
    return :menupret;
}

// L'écran « Sport », la sélection descendue sur le surf (trois appuis sur le bouton du bas à gauche).
(:scenario_sportsurf)
function scenarioDemo() as Symbol {
    return :sportsurf;
}

// La boussole des vagues, après le surf validé sur « Sport », vagues du 240.
(:scenario_vagues)
function scenarioDemo() as Symbol {
    return :vagues;
}

// « Prêt » avec le surf et les vagues du 240, venu de « Sport » par la boussole des vagues.
(:scenario_surf)
function scenarioDemo() as Symbol {
    return :surf;
}

// « Prêt » avec le surf, après « sans vagues » à la boussole.
(:scenario_surfsansvagues)
function scenarioDemo() as Symbol {
    return :surfsansvagues;
}

// Session en cours en surf : « Général » seul, « max sur 30 s ».
(:scenario_surfmarche)
function scenarioDemo() as Symbol {
    return :surfmarche;
}

// Session en cours en surf, menu de l'application ouvert comme par les vrais boutons : sur « Vagues ».
(:scenario_surfmenu)
function scenarioDemo() as Symbol {
    return :surfmenu;
}

// Session de voile en cours, puis le bouton du bas à droite, par la fonction qu'il appelle : la saisie du vent.
(:scenario_basdroit)
function scenarioDemo() as Symbol {
    return :basdroit;
}

// Session de surf en cours, puis le bouton du bas à droite, par la fonction qu'il appelle : la saisie des vagues.
(:scenario_surfbasdroit)
function scenarioDemo() as Symbol {
    return :surfbasdroit;
}

// L'écran « Timer », en session d'entraînement : au travail, au repos, timer en pause ; « Prêt », le menu des séances
// ouvert ; « Sport » sur les activités reçues du téléphone.
(:scenario_timer)
function scenarioDemo() as Symbol {
    return :timer;
}

(:scenario_timerrepos)
function scenarioDemo() as Symbol {
    return :timerrepos;
}

(:scenario_timerpause)
function scenarioDemo() as Symbol {
    return :timerpause;
}

// Le même timer : « Général » avec le logo du haut droit ; tout en pause ; l'écran de choix de la pause. Puis le timer seul,
// venu du téléphone, sans session ici : personne n'enregistre, l'écran de choix ouvert (« enregistrer ici »), ou le
// téléphone seul enregistre.
(:scenario_timergeneral)
function scenarioDemo() as Symbol {
    return :timergeneral;
}

(:scenario_pausetotale)
function scenarioDemo() as Symbol {
    return :pausetotale;
}

(:scenario_choixpause)
function scenarioDemo() as Symbol {
    return :choixpause;
}

// Le timer seul en pause, puis le bas droit : le menu, « Tout mettre en pause » en tête.
(:scenario_timermenu)
function scenarioDemo() as Symbol {
    return :timermenu;
}

(:scenario_timersansenreg)
function scenarioDemo() as Symbol {
    return :timersansenreg;
}

(:scenario_choixsansenreg)
function scenarioDemo() as Symbol {
    return :choixsansenreg;
}

(:scenario_timertel)
function scenarioDemo() as Symbol {
    return :timertel;
}

// « Timer » avec la vitesse, en session d'entraînement et avec des positions : pendant un travail ; pendant un repos, la
// moyenne de la répétition finie.
(:scenario_timervitesse)
function scenarioDemo() as Symbol {
    return :timervitesse;
}

(:scenario_timermoyenne)
function scenarioDemo() as Symbol {
    return :timermoyenne;
}

// Le journal des timers dans le fichier FIT : une session de voile au résumé le plus rempli, deux timers, « Passer », pause
// et reprise, une commande après l'arrêt de la session, puis « Enregistrer ». La sortie du simulateur dit les mots attendus.
(:scenario_timerjournal)
function scenarioDemo() as Symbol {
    return :timerjournal;
}

(:scenario_seances)
function scenarioDemo() as Symbol {
    return :seances;
}

(:scenario_sportactivites)
function scenarioDemo() as Symbol {
    return :sportactivites;
}

// Les timers de muscu du téléphone : la ligne « Timer » d'Entraînement choisie, leur liste ouverte, l'un d'eux lancé.
(:scenario_lignetimer)
function scenarioDemo() as Symbol {
    return :lignetimer;
}

(:scenario_listetimers)
function scenarioDemo() as Symbol {
    return :listetimers;
}

(:scenario_timermuscu)
function scenarioDemo() as Symbol {
    return :timermuscu;
}

// Session en cours, la pause demandée par le vrai bouton et jamais confirmée ; la demande est refaite avant de passer, pour
// que la capture la montre. La sortie du simulateur dit chaque seconde si la montre enregistre : toujours vrai.
(:scenario_pausedemandee)
function scenarioDemo() as Symbol {
    return :pausedemandee;
}

// Session en cours que la montre refuse de lancer, à chaque essai (departRefuse, Enregistreur.mc) : le bandeau d'alerte.
(:scenario_nonenregistre)
function scenarioDemo() as Symbol {
    return :nonenregistre;
}

// Une vraie session arrêtée dans le dos de l'application : relancée d'elle-même après RELANCE_MS ; puis une vraie pause,
// que rien ne relance. La sortie du simulateur dit l'état chaque seconde.
(:scenario_relance)
function scenarioDemo() as Symbol {
    return :relance;
}

// Session en cours ici, que le téléphone n'enregistre pas, ou pour laquelle il attend d'être ouvert (Depart.mc) : le bandeau,
// redit chaque seconde pour que la capture le montre.
(:scenario_telabsent)
function scenarioDemo() as Symbol {
    return :telabsent;
}

(:scenario_telouvrir)
function scenarioDemo() as Symbol {
    return :telouvrir;
}

// L'écran de données montré par la démonstration, choisi à la construction comme le scénario (annotations
// :ecran_<nom>, base.excludeAnnotations du jungle) ; « Général » (:ecran_vitesse) sans autre réglage, « VMG » par
// :ecran_vent.
(:ecran_vitesse)
function ecranDemo() as Symbol {
    return :vitesse;
}

(:ecran_vent)
function ecranDemo() as Symbol {
    return :vent;
}

(:ecran_pumping)
function ecranDemo() as Symbol {
    return :pumping;
}

(:debug)
module Demonstration {

    // Vitesses d'une boucle de 30 s, en nœuds : un bord de wing autour de 18 nœuds, une accélération à 23,1.
    const BOUCLE_NOEUDS = [
        17.6f, 18.0f, 18.3f, 18.4f, 18.9f, 19.4f, 20.2f, 21.5f, 22.6f, 23.1f,
        23.1f, 23.1f, 22.4f, 21.0f, 19.8f, 19.0f, 18.6f, 18.2f, 17.9f, 17.7f,
        17.5f, 17.8f, 18.1f, 18.4f, 18.6f, 18.4f, 18.2f, 18.3f, 18.4f, 18.4f
    ] as Array<Float>;
    // Vent (ou vagues) saisi par la démonstration, d'où il vient, en degrés.
    const VENT_DEG = 240;
    // Parcours : secondes du premier bord, durée du virage (s) et sa vitesse (nœuds), secondes déjà parcourues au
    // début de la démonstration (le second bord en a alors 44, assez pour être reconnu).
    const SECONDES_PREMIER_BORD = 90;
    const SECONDES_VIRAGE = 6;
    const NOEUDS_VIRAGE = 8.0f;
    // Vitesse à pied du scénario « apied », rapportée au parcours de wing : environ 1,5 m/s.
    const FACTEUR_A_PIED = 0.16f;
    // Vitesses des familles à terre, rapportées au même parcours : environ 10 et 30 km/h.
    const FACTEUR_COURSE = 0.3f;
    const FACTEUR_VELO = 0.9f;
    // Appuis sur le bouton du bas à gauche de « Sport », depuis la voile, pour choisir la famille d'un scénario ; un
    // scénario absent reste en voile.
    const APPUIS = {
        :sportpied => 1, :pied => 1, :retour => 1, :piedmarche => 1, :piedmenu => 1,
        :sportvelo => 2, :velo => 2, :velomarche => 2,
        :sportsurf => 3, :surf => 3, :surfmarche => 3, :surfmenu => 3, :vagues => 3, :surfsansvagues => 3, :surfbasdroit => 3,
        :sportentrainement => 4, :entrainement => 4, :timer => 4, :timerrepos => 4, :timerpause => 4, :seances => 4,
        :timergeneral => 4, :pausetotale => 4, :choixpause => 4, :timermenu => 4, :timervitesse => 4, :timermoyenne => 4
    } as Dictionary<Symbol, Number>;
    // Scénarios du timer, en session d'entraînement ; les deux derniers ont aussi des positions.
    const AVEC_TIMER = [:timer, :timerrepos, :timerpause, :timergeneral, :pausetotale, :choixpause, :timermenu, :timervitesse, :timermoyenne] as Array<Symbol>;
    // Scénarios du timer du téléphone, sans session ici.
    const TIMER_SEUL = [:timersansenreg, :choixsansenreg, :timertel] as Array<Symbol>;
    // Secondes entre deux demandes du scénario « pausedemandee », moins que CHOIX_PAUSE_MS.
    const SECONDES_DEMANDE = 3;
    // Scénario « relance » : secondes, après le parcours passé, où la montre perd la session, puis où l'on met en pause.
    const PERTE_S = 5;
    const PAUSE_APRES_S = 15;
    // Durée de l'appui tenu du scénario « tenue », en secondes (battements de seconde()).
    const SECONDES_TENUE = 3;
    const SECONDES_PASSEES = 140;
    // Clapot du cap, en degrés.
    const CLAPOT_DEG = 3.0f;
    // Départ : latitude et longitude en radians (43,5° N, 3,9° E).
    const LAT_DEPART = 0.7592182d;
    const LON_DEPART = 0.0680678d;
    // Distance déjà parcourue au début de la démonstration, en mètres, et durée au chronomètre, en millisecondes.
    const DISTANCE_DEPART_M = 12050.0f;
    const DUREE_DEPART_MS = 5040000;
    // Fréquence cardiaque de la démonstration, en battements par minute : en session et avant le départ.
    const FC_SESSION = 142;
    const FC_REPOS = 72;
    // Cadence de pumping montrée sur l'écran « Pumping », qui n'a pas encore de calcul, en coups par minute.
    const CADENCE_PUMPING = 48;
    // Attente avant de jouer le scénario, en millisecondes : le temps que la vue soit montrée.
    const ATTENTE_MS = 500;
    // Le parcours passé est donné par paquets de POINTS_PAR_PAQUET positions, toutes les PAQUET_MS millisecondes.
    const POINTS_PAR_PAQUET = 10;
    const PAQUET_MS = 100;

    // Boussole simulée des scénarios de saisie : vrai quand la démonstration fournit le cap de la montre (capSimule,
    // degrés, null pour une montre sans boussole) à la place de la boussole.
    var boussoleSimulee as Boolean = false;
    var capSimule as Float or Null = null;

    var _enregistreur as Enregistreur or Null = null;
    var _scenario as Symbol = :aucun;
    var _minuteur as Timer.Timer or Null = null;
    var _pas as Number = 0;
    // Date du premier point du parcours passé, en secondes depuis 1970.
    var _origine as Number = 0;
    var _lat as Double = LAT_DEPART;
    var _lon as Double = LON_DEPART;
    var _dureeMs as Number = DUREE_DEPART_MS;
    // Bouton tenu du scénario « tenue » : les boutons de la saisie, et les secondes écoulées depuis l'enfoncement.
    var _boutonsSaisie as SaisieVentBoutons or Null = null;
    var _secondesTenues as Number = 0;

    // Vrai si un scénario est joué : les mesures de la montre ne sont alors plus lues.
    function lancer(enregistreur as Enregistreur) as Boolean {
        _scenario = scenarioDemo();
        if (_scenario == :aucun) {
            return false;
        }
        _enregistreur = enregistreur;
        var minuteur = new Timer.Timer();
        minuteur.start(new Lang.Method(Demonstration, :jouer), ATTENTE_MS, false);
        _minuteur = minuteur;
        return true;
    }

    function jouer() as Void {
        var e = _enregistreur;
        if (e == null) {
            return;
        }
        // GPS prêt, sauf pendant la recherche.
        if (_scenario != :recherche) {
            e.recevoirPosition(maintenant(), null, null, null, null, Position.QUALITY_GOOD);
        }
        simulerBoussole();
        var app = Application.getApp() as TrackerApp;
        if (_scenario == :sportactivites) {
            retenirActivites([["running", "Course", 20, 0xD93636], ["a-marche", "Marche", 20, 0xF66B75], ["wingfoil", "Voile", 9, 0x2F6FD6], ["a-gravel", "Gravel", 40, 0x67AC6C], ["a-trail", "Trail", 20, 0xF0504A]]);
            e.activite = FAMILLE_A_PIED;
            e.ouverture.commencer(e);
            app.suivreOuverture();
            e.ouverture.changerSport(e, 1);
            return;
        }
        if (_scenario == :lignetimer || _scenario == :listetimers || _scenario == :timermuscu) {
            retenirActivites([["run-intervals", "Fractionné à pied", 80, 0xC25700], ["bike-intervals", "Fractionné vélo", 81, 0xC07243]]);
            e.timer.retenirTimers([["Muscu salle", [[1, 5, 40, 120]]], ["Muscu 2X5 rep 4min", [[1, 2, 60, 240]]], ["Gainage", [[1, 6, 45, 15]]]]);
            e.activite = FAMILLE_ENTRAINEMENT;
            e.ouverture.commencer(e);
            app.suivreOuverture();
            while (!e.ouverture.surTimer()) {
                e.ouverture.changerSport(e, 1);
            }
            var boutonsSport = app.sport();
            if (_scenario != :lignetimer && boutonsSport != null) {
                boutonsSport.valider();
            }
            if (_scenario == :timermuscu) {
                // Le choix du premier, comme MenuTimerBoutons.onSelect.
                WatchUi.popView(WatchUi.SLIDE_DOWN);
                choisirDansMenuTimer(e, e.timer.timers[0], false);
            }
            return;
        }
        if (_scenario == :timerjournal) {
            // Un identifiant aussi long que le champ en permet, un vent : 236 octets au résumé.
            retenirActivites([["a-0123456789abcdef0123456789abcdef01234", "Wing", 9, 0x2F6FD6]]);
            e.activite = CODE_RECUES;
            e.saisirDirection(VENT_DEG);
            e.timer.retenirSeances([["A", [[0, 0, 10], [1, 3, 10, 5]]], ["B", [[1, 4, 8, 0], [0, 1, 20]]]]);
            e.timer.choisie = e.timer.seances[0];
            e.demarrerOuPause();
            app.montrerTimer();
            relancer(:journal, 1000);
            return;
        }
        if (TIMER_SEUL.indexOf(_scenario) >= 0) {
            // Le timer pris comme de la liaison, sans message : la démonstration n'a pas de téléphone.
            e.activite = FAMILLE_ENTRAINEMENT;
            e.recevoirFc(FC_SESSION);
            e.timer.telephone = _scenario == :timertel ? ENR_COURS : ENR_AUCUN;
            e.timer.recevoir(maintenant().toLong() * 1000 - 255000, "10 × 1:00", [[1, 10, 60, 45]] as Array<Array<Number>>, [] as Array<Number>, null);
            app.montrerTimer();
            var vueSeule = app.vue();
            if (_scenario == :choixsansenreg && vueSeule != null) {
                new TrackerBoutons(e, vueSeule).boutonHaut();
            }
            return;
        }
        if (AVEC_TIMER.indexOf(_scenario) >= 0 || _scenario == :seances) {
            e.timer.retenirSeances([["10 × 1:00", [[1, 10, 60, 60]]], ["Pyramide", [[0, 0, 600], [1, 3, 30, 30], [1, 3, 60, 60]]], ["Courtes", [[1, 1, 60, 0], [1, 10, 10, 45]]]]);
        }
        // L'écran « Sport », depuis la voile : y choisir la famille par les fonctions des boutons de gauche, puis le
        // laisser à l'écran, ou valider.
        var sport = app.sport();
        if (sport != null) {
            e.activite = FAMILLE_VOILE;
            WatchUi.requestUpdate();
            var appuis = APPUIS[_scenario];
            for (var i = 0; appuis != null && i < appuis; i++) {
                sport.changer(1);
            }
            if (_scenario == :sport || _scenario == :sportpied || _scenario == :sportvelo || _scenario == :sportsurf || _scenario == :sportentrainement) {
                e.recevoirFc(FC_REPOS);
                return;
            }
            sport.valider();
        }
        // La boussole de l'ouverture, réglée sur le 240 (vent ou vagues ; vent du 20 pour saisie20) ; la laisser à
        // l'écran, ou la passer par ses boutons : « OK », ou « sans vent », « sans vagues » quand la direction doit
        // rester inconnue.
        var ouverture = app.ouverture();
        if (ouverture != null) {
            ouverture[0].degres = _scenario == :saisie20 ? 20 : VENT_DEG;
            if (_scenario == :ouverture || _scenario == :vagues) {
                e.recevoirFc(FC_REPOS);
                return;
            }
            if (_scenario == :inconnu || _scenario == :sansvent || _scenario == :surfsansvagues) {
                ouverture[1].renoncer();
            } else {
                ouverture[1].valider();
            }
        }
        if (_scenario == :retour) {
            // Le bouton du bas à droite de « Prêt », par la fonction qu'il appelle : retour à « Sport ».
            var vue = app.vue();
            if (vue != null) {
                new TrackerBoutons(e, vue).boutonRetour();
            }
        }
        if (_scenario == :avant || _scenario == :pied || _scenario == :velo || _scenario == :entrainement || _scenario == :sansvent || _scenario == :recherche || _scenario == :retour || _scenario == :menupret || _scenario == :surf || _scenario == :surfsansvagues) {
            e.recevoirFc(FC_REPOS);
            if (_scenario == :menupret) {
                // Le menu de l'appui long du milieu à gauche, sur « Quitter » pour que la capture le montre (le menu
                // de la montre n'a que deux lignes à l'écran) ; les vrais boutons l'ouvrent sur « Vent ».
                var vuePret = app.vue();
                if (vuePret != null) {
                    ouvrirMenu(e, vuePret.palette(), :quitter);
                }
            }
            return;
        }
        if (_scenario == :seances) {
            return;
        }
        if (AVEC_TIMER.indexOf(_scenario) >= 0) {
            // Le menu des séances refermé sur la première ; le timer avancé de deux répétitions, ou jusqu'à un repos.
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            e.timer.choisie = e.timer.seances[_scenario == :timerrepos ? 1 : (_scenario == :timermoyenne ? 2 : 0)];
            e.demarrerOuPause();
            var c = e.timer.course;
            if (c != null) {
                // « timermoyenne » commence avec la troisième répétition de sa seconde série : dix secondes de positions, puis
                // le repos.
                c.departMs -= _scenario == :timerrepos ? 795000 : (_scenario == :timermoyenne ? 173000 : 255000);
                e.timer.recevoir(c.departMs, c.nom, c.blocs, [] as Array<Number>, null);
            }
            var vueTimer = app.vue();
            if (vueTimer != null) {
                // Les vrais boutons : le haut droit ouvre l'écran de choix, un second appui met le timer seul en pause, le
                // milieu gauche tout.
                var boutons = new TrackerBoutons(e, vueTimer);
                if (_scenario == :choixpause || _scenario == :timerpause || _scenario == :pausetotale || _scenario == :timermenu) {
                    boutons.boutonHaut();
                }
                if (_scenario == :timerpause || _scenario == :timermenu) {
                    boutons.boutonHaut();
                    if (_scenario == :timermenu) {
                        boutons.boutonRetour();
                    }
                } else if (_scenario == :pausetotale) {
                    boutons.choisirToutOuIci();
                } else if (_scenario == :timergeneral) {
                    vueTimer.montrer(:vitesse);
                }
            }
            e.recevoirFc(FC_SESSION);
            if (_scenario == :timervitesse || _scenario == :timermoyenne) {
                relancer(:seconde, 1000);
            }
            return;
        }
        // Le bouton du haut, comme un appui : la session démarre.
        e.demarrerOuPause();
        var mesures = e.mesures;
        if (mesures != null) {
            mesures.distanceM = DISTANCE_DEPART_M;
        }
        // Les dernières secondes du parcours, deux bords et le virage entre eux, par paquets : d'un seul coup, elles
        // dépassent le temps de calcul qu'une petite montre accorde.
        _origine = maintenant() - SECONDES_PASSEES;
        relancer(:rattraper, PAQUET_MS);
    }

    // Le scénario « timerjournal », une étape par seconde.
    function journal() as Void {
        var e = _enregistreur;
        if (e == null) {
            return;
        }
        _pas += 1;
        if (_pas == 4 || _pas == 9) {
            e.timer.commander(CMD_PASSER);
        } else if (_pas == 6) {
            e.timer.commander(CMD_PAUSE);
        } else if (_pas == 8) {
            e.timer.commander(CMD_REPRENDRE);
        } else if (_pas == 11) {
            e.timer.lancer(e.timer.seances[1]);
        } else if (_pas == 14) {
            // La dernière commande n'est écrite qu'une fois la session de la montre arrêtée (sauver).
            var minuteur = _minuteur;
            if (minuteur != null) {
                minuteur.stop();
            }
            e.mettreEnPause();
            e.timer.commander(CMD_PASSER);
            System.println("journal " + journalDesTimers(e.timer.pourLeJournal(), JOURNAL_MOTS));
            choisirDansMenu(e, :enregistrer);
        }
    }

    // Un paquet du parcours passé ; le dernier fini, la suite du scénario.
    function rattraper() as Void {
        var e = _enregistreur;
        if (e == null) {
            return;
        }
        var fin = _pas + POINTS_PAR_PAQUET;
        while (_pas < fin && _pas < SECONDES_PASSEES) {
            avancer(e, _origine + _pas);
        }
        if (_pas < SECONDES_PASSEES) {
            return;
        }
        var minuteur = _minuteur;
        if (minuteur != null) {
            minuteur.stop();
        }
        poursuivre(e);
    }

    // Le parcours passé donné : fréquence cardiaque, durée, puis ce que fait le scénario.
    function poursuivre(e as Enregistreur) as Void {
        e.recevoirFc(FC_SESSION);
        e.recevoirDuree(_dureeMs);
        e.voile.cadenceParMin = CADENCE_PUMPING;
        if (_scenario == :perdu) {
            e.recevoirPosition(maintenant(), null, null, null, null, Position.QUALITY_LAST_KNOWN);
        } else if (_scenario == :pause || _scenario == :fin) {
            e.demarrerOuPause();
        }
        if (_scenario == :enregistrer || _scenario == :refus) {
            // Le choix « Enregistrer » du menu, par la fonction qu'il appelle, la session en cours.
            choisirDansMenu(e, :enregistrer);
            if (_scenario == :enregistrer) {
                return;
            }
        }
        var vue = (Application.getApp() as TrackerApp).vue();
        if (vue != null) {
            vue.montrer(ecranDemo());
            if (_scenario == :menu || _scenario == :surfmenu || _scenario == :piedmenu) {
                // Comme les vrais boutons : sur « Vent », sur « Vagues » pour le surf, sur « Retour » à pied.
                ouvrirMenu(e, vue.palette(), :direction);
            } else if (_scenario == :fin) {
                // Le menu du bouton du bas à droite, sur « Enregistrer » pour que la capture montre les sous-libellés ;
                // les vrais boutons l'ouvrent sur « Vent ».
                ouvrirMenu(e, vue.palette(), :enregistrer);
            } else if (_scenario == :basdroit || _scenario == :surfbasdroit) {
                // Le bouton du bas à droite, la session en cours : la saisie de la direction de l'activité.
                new TrackerBoutons(e, vue).boutonRetour();
            } else if (_scenario == :pausedemandee) {
                new TrackerBoutons(e, vue).boutonHaut();
            } else if (boussoleSimulee) {
                var saisie = ouvrirSaisieVent(e, vue.palette());
                if (_scenario == :tenue) {
                    // Le bouton du milieu à gauche enfoncé ; seconde() le relâche après SECONDES_TENUE.
                    saisie[1].appuyer(1);
                    _boutonsSaisie = saisie[1];
                }
            }
        }
        relancer(:seconde, 1000);
    }

    // Chaque seconde : une position, la fréquence cardiaque, la durée qui avance tant que la session n'est ni en pause ni
    // perdue, comme le chronomètre de la montre.
    function seconde() as Void {
        var e = _enregistreur;
        if (e == null) {
            return;
        }
        if (_scenario == :perdu) {
            e.recevoirPosition(maintenant(), null, null, null, null, Position.QUALITY_LAST_KNOWN);
        } else {
            avancer(e, maintenant());
        }
        e.recevoirFc(FC_SESSION + _pas % 4);
        if (_scenario == :pausedemandee) {
            var vue = (Application.getApp() as TrackerApp).vue();
            if (_pas % SECONDES_DEMANDE == 0 && vue != null) {
                vue.fermerChoix();
                new TrackerBoutons(e, vue).boutonHaut();
            }
            System.println("pause demandee " + (vue != null && vue.choixMontre()) + ", enregistre " + e.enregistreVraiment());
        }
        if (_scenario == :telabsent || _scenario == :telouvrir) {
            e.depart.annoncer(_scenario == :telabsent ? :absent : :ouvrir, System.getTimer());
        }
        if (_scenario == :relance) {
            var k = _pas - SECONDES_PASSEES;
            if (k == PERTE_S) {
                e.perdreLaSession();
            } else if (k == PAUSE_APRES_S) {
                e.demarrerOuPause();
            }
            var info = Activity.getActivityInfo();
            System.println("relance " + k + " s, " + (e.etat == EN_COURS ? "en cours" : "en pause") + ", enregistre " + e.enregistreVraiment()
                + ", alerte " + e.enregistrementPerdu() + ", chronometre " + (info != null ? info.timerTime : null));
        }
        var boutons = _boutonsSaisie;
        if (boutons != null) {
            _secondesTenues += 1;
            if (_secondesTenues >= SECONDES_TENUE) {
                boutons.relacher();
                _boutonsSaisie = null;
            }
        }
        if (e.etat == EN_COURS && !e.enregistrementPerdu()) {
            _dureeMs += 1000;
        }
        if (e.etat != AVANT_DEPART) {
            e.recevoirDuree(_dureeMs);
        }
    }

    // Une seconde de parcours : la position avance au cap et à la vitesse du moment, et la montre la reçoit, sans cap
    // du GPS (les calculs le tirent des positions).
    function avancer(e as Enregistreur, dateS as Number) as Void {
        var allure = capEtNoeuds(_pas);
        var vitesse = enMetresParSeconde(allure[1]);
        var cap = Math.toRadians(allure[0].toDouble());
        _lat = (_lat + vitesse.toDouble() * Math.cos(cap) / RAYON_TERRE_M).toDouble();
        _lon = (_lon + vitesse.toDouble() * Math.sin(cap) / (RAYON_TERRE_M * Math.cos(_lat))).toDouble();
        e.recevoirPosition(dateS, vitesse, _lat, _lon, null, Position.QUALITY_GOOD);
        _pas += 1;
    }

    // Cap (degrés) et vitesse (nœuds) à la seconde k du parcours : premier bord, virage régulier, second bord, avec
    // un peu de clapot. Au près (scénarios ordinaires) : tribord à 50° du vent, virement, bâbord à 50°, un peu moins
    // vite. Au portant (descente) : tribord à 145°, empannage, bâbord à 145°. À grande vitesse (rapide) : bâbord à 40°.
    // À pied (apied) : le même parcours au près, vers 1,5 m/s ; familles à terre (piedmarche, velomarche) : le même, à
    // leur vitesse.
    function capEtNoeuds(k as Number) as [Float, Float] {
        var capPremier = 190.0f;
        var capSecond = 290.0f;
        var facteurPremier = 1.0f;
        var facteurSecond = 0.9f;
        if (_scenario == :apied) {
            facteurPremier = FACTEUR_A_PIED;
            facteurSecond = FACTEUR_A_PIED;
        } else if (_scenario == :piedmarche || _scenario == :piedmenu || _scenario == :timervitesse || _scenario == :timermoyenne) {
            facteurPremier = FACTEUR_COURSE;
            facteurSecond = FACTEUR_COURSE;
        } else if (_scenario == :velomarche) {
            facteurPremier = FACTEUR_VELO;
            facteurSecond = FACTEUR_VELO;
        } else if (_scenario == :descente) {
            capPremier = 95.0f;
            capSecond = 25.0f;
            facteurSecond = 1.0f;
        } else if (_scenario == :rapide) {
            capSecond = 280.0f;
            facteurSecond = 1.8f;
        }
        var noeuds = BOUCLE_NOEUDS[k % BOUCLE_NOEUDS.size()];
        var clapot = CLAPOT_DEG * Math.sin(k / 3.0f).toFloat();
        if (k < SECONDES_PREMIER_BORD) {
            return [capPremier + clapot, noeuds * facteurPremier];
        }
        if (k < SECONDES_PREMIER_BORD + SECONDES_VIRAGE) {
            var part = (k - SECONDES_PREMIER_BORD + 1).toFloat() / SECONDES_VIRAGE;
            return [capPremier + ecartDegres(capSecond, capPremier) * part, NOEUDS_VIRAGE * facteurPremier];
        }
        return [capSecond + clapot, noeuds * facteurSecond];
    }

    // Le cap de la montre des scénarios de saisie : 0, 70 ou 200 degrés, ou aucune boussole.
    function simulerBoussole() as Void {
        var auNord = _scenario == :saisie || _scenario == :tenue || _scenario == :ouverture || _scenario == :vagues
            || _scenario == :basdroit || _scenario == :surfbasdroit;
        boussoleSimulee = auNord || _scenario == :saisie70 || _scenario == :saisie200
            || _scenario == :saisie20 || _scenario == :saisiefixe;
        if (auNord) {
            capSimule = 0.0f;
        } else if (_scenario == :saisie70 || _scenario == :saisie20) {
            capSimule = 70.0f;
        } else if (_scenario == :saisie200) {
            capSimule = 200.0f;
        }
    }

    // Relance le seul minuteur de la démonstration sur une autre fonction, répétée toutes les periodeMs : la montre
    // n'accorde que trois minuteurs, et à l'ouverture la boussole garde le sien un instant après avoir été remplacée.
    function relancer(fonction as Symbol, periodeMs as Number) as Void {
        var minuteur = _minuteur;
        if (minuteur == null) {
            minuteur = new Timer.Timer();
            _minuteur = minuteur;
        }
        minuteur.stop();
        minuteur.start(new Lang.Method(Demonstration, fonction) as Method() as Void, periodeMs, true);
    }

    function maintenant() as Number {
        return Time.now().value();
    }

    function enMetresParSeconde(noeuds as Float) as Float {
        return noeuds / NOEUDS_PAR_MS;
    }
}
