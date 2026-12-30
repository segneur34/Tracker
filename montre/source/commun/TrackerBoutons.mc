import Toybox.Application;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Ce qu'ont en commun les boutons de la vue principale, de « Sport » et de la saisie de la direction : l'enregistreur, et
// le toucher ignoré, chaque geste rendant vrai (tout se fait aux boutons, jamais au doigt).
class BoutonsSansToucher extends WatchUi.InputDelegate {

    hidden var _enregistreur as Enregistreur;

    function initialize(enregistreur as Enregistreur) {
        InputDelegate.initialize();
        _enregistreur = enregistreur;
    }

    function onTap(evenement as WatchUi.ClickEvent) as Boolean {
        return true;
    }

    function onHold(evenement as WatchUi.ClickEvent) as Boolean {
        return true;
    }

    function onSwipe(evenement as WatchUi.SwipeEvent) as Boolean {
        return true;
    }

    function onFlick(evenement as WatchUi.FlickEvent) as Boolean {
        return true;
    }
}

// L'écran de la phase de l'ouverture où l'on vient de passer (TrackerApp.suivreOuverture), après chaque choix de
// « Sport », de la boussole de l'ouverture ou du retour de « Prêt ».
function montrerPhase() as Void {
    var app = Application.getApp() as TrackerApp;
    app.suivreOuverture();
    // À l'entraînement, « Prêt » demande d'abord la séance qui partira avec la session, s'il y en a de gardées.
    var enregistreur = app.enregistreur();
    var ouverture = enregistreur.ouverture;
    if (ouverture.phase == :pret && !ouverture.enArriere && familleDeCode(enregistreur.activite) == FAMILLE_ENTRAINEMENT
        && enregistreur.timer.seances.size() > 0 && !enregistreur.timer.actif()) {
        ouvrirMenuTimer(enregistreur, true, false);
    }
}

// Les boutons de la vue principale. Tout se fait aux boutons, jamais au doigt (doigts mouillés) : le toucher est
// ignoré. En haut à droite : démarrer, reprendre ; mettre en pause en deux appuis, dans tous les sports (ChoixPause.mc) ;
// entre les deux, le bas droit referme la question sans rien changer. En bas à droite (retour) : sur « Prêt », le retour à
// l'écran « Sport » (l'écran le dit) ; en session et en pause, ce que dit basDroitEnSession. Milieu et bas à gauche : en
// session, l'écran précédent et suivant ; rien sur « Prêt », où l'activité ne se change plus ; appui long du milieu à
// gauche : le menu de l'application, sur « Prêt », en session et en pause.
class TrackerBoutons extends BoutonsSansToucher {

    hidden var _vue as TrackerVue;

    function initialize(enregistreur as Enregistreur, vue as TrackerVue) {
        BoutonsSansToucher.initialize(enregistreur);
        _vue = vue;
    }

    function onKey(evenement as WatchUi.KeyEvent) as Boolean {
        var touche = evenement.getKey();
        // Session terminée, fermeture en cours : aucun bouton ne relance rien (la lumière reste à la montre).
        if (_enregistreur.fermeture) {
            return touche != WatchUi.KEY_LIGHT;
        }
        if (touche == WatchUi.KEY_ENTER || touche == WatchUi.KEY_START) {
            boutonHaut();
            return true;
        }
        if (touche == WatchUi.KEY_ESC) {
            return boutonRetour();
        }
        // Boutons de gauche : sur l'écran de choix d'un timer, ce qui y est écrit ; en session, l'écran précédent ou suivant,
        // la question de la pause refermée ; rien sur « Prêt ».
        if (touche == WatchUi.KEY_UP || touche == WatchUi.KEY_DOWN) {
            if (_vue.choixMontre() && _enregistreur.timer.actif()) {
                if (touche == WatchUi.KEY_UP) {
                    choisirToutOuIci();
                } else {
                    _vue.fermerChoix();
                    ouvrirMenuDuChoix(_enregistreur, _vue.palette());
                }
                return true;
            }
            if (_enregistreur.etat == AVANT_DEPART) {
                return true;
            }
            _vue.fermerChoix();
            if (touche == WatchUi.KEY_UP) {
                _vue.ecranPrecedent();
            } else {
                _vue.ecranSuivant();
            }
            return true;
        }
        // Appui long du milieu à gauche : le menu de l'application, avant le départ, en session et en pause.
        if (touche == WatchUi.KEY_MENU) {
            _vue.fermerChoix();
            ouvrirMenu(_enregistreur, _vue.palette(), :direction);
            return true;
        }
        return false;
    }

    // Démarrer, ouvrir le choix de la pause puis la confirmer, reprendre, ou relancer (actionHautDroit, ChoixPause.mc). Aussi appelé
    // par la démonstration.
    function boutonHaut() as Void {
        var timer = _enregistreur.timer;
        var action = actionHautDroit(timer.actif(), _enregistreur.quelqueChoseEnPause(), _vue.choixMontre(), _enregistreur.etat == EN_COURS, _enregistreur.enregistrementPerdu());
        if (action == :choisir) {
            _vue.ouvrirChoix();
            // Sans timer, l'écran ne change qu'en son milieu : la montre le dit aussi au poignet.
            if (!timer.actif()) {
                _enregistreur.vibrerDemande();
            }
            return;
        }
        if (action == :confirmer) {
            if (!_vue.choix.confirmer(System.getTimer())) {
                return;
            }
            _vue.fermerChoix();
        }
        if (action == :pauseTimer) {
            timer.commander(CMD_PAUSE);
            _vue.fermerChoix();
            _vue.montrer(:timer);
        } else if (action == :reprendre) {
            _enregistreur.toutReprendre();
        } else if (action == :relancer) {
            _enregistreur.enregistrerIci();
        } else {
            _enregistreur.demarrerOuPause();
        }
        direSiBesoin();
    }

    // Milieu gauche de l'écran de choix : tout en pause, ou enregistrer ici quand personne n'enregistre ; puis « Timer ».
    function choisirToutOuIci() as Void {
        if (choixMilieuGauche(_enregistreur.ditEnregistrer(),_enregistreur.timer.telephone) == :tout) {
            _enregistreur.toutMettreEnPause();
        } else {
            _enregistreur.enregistrerIci();
        }
        _vue.fermerChoix();
        _vue.montrer(:timer);
        direSiBesoin();
    }

    hidden function direSiBesoin() as Void {
        if (_enregistreur.timer.aDire) {
            direLeTimerAuTelephone();
        } else {
            direLeDepartAuTelephone(_enregistreur);
        }
        WatchUi.requestUpdate();
    }

    // Retour (aussi appelé par la démonstration) : sur « Prêt », l'écran « Sport » ; en pause, le menu de
    // l'application, le même que celui de l'appui long ; en session en cours, la saisie de la direction de l'activité,
    // la même que celle de la ligne « Vent » ou « Vagues » du menu, dont « OK » et « annuler » ramènent à l'écran de
    // session d'où elle est partie.
    //
    // Le choix de la pause ouvert, il se referme, rien n'a changé. Pendant un timer, quelque chose en pause : le menu de
    // l'application.
    function boutonRetour() as Boolean {
        if (_vue.choixMontre()) {
            _vue.fermerChoix();
            return true;
        }
        if (_enregistreur.timer.actif() && _enregistreur.quelqueChoseEnPause()) {
            ouvrirMenu(_enregistreur, _vue.palette(), :direction);
            return true;
        }
        // Un timer seul, sans session : son menu ; le retour à « Sport » revient une fois le timer arrêté.
        if (_enregistreur.etat == AVANT_DEPART && _enregistreur.timer.actif()) {
            ouvrirMenuTimer(_enregistreur, false, true);
            return true;
        }
        if (_enregistreur.ouverture.revenirAuSport(_enregistreur)) {
            _enregistreur.timer.choisie = null;
            montrerPhase();
            return true;
        }
        var action = basDroitEnSession(_enregistreur.etat, _enregistreur.activiteCourante().saisitDirection());
        if (action == :menu) {
            ouvrirMenu(_enregistreur, _vue.palette(), :direction);
        } else if (action == :direction) {
            ouvrirSaisieVent(_enregistreur, _vue.palette());
        } else if (_enregistreur.timer.actif() || _enregistreur.timer.seances.size() > 0) {
            ouvrirMenuTimer(_enregistreur, false, true);
        }
        return true;
    }
}

// Ce que fait le bas droit une fois la session partie ; le seul endroit qui en décide. En pause, le menu de
// l'application (:menu). En session en cours, un raccourci vers la saisie de la direction de l'activité (:direction,
// comme la ligne « Vent » ou « Vagues » du menu) pour une activité qui en saisit une, le vent ou les vagues, d'après la
// table des activités ; sinon rien (null) : un appui malheureux ne quitte ni ne perd jamais la session, qui continue
// d'enregistrer sous la saisie.
function basDroitEnSession(etat as EtatSession, saisitDirection as Boolean) as Symbol or Null {
    if (etat == EN_PAUSE) {
        return :menu;
    }
    return etat == EN_COURS && saisitDirection ? :direction : null;
}

// Les lignes du menu de l'application, dans l'ordre, selon le moment et l'activité ; le seul endroit qui en décide.
// Pour une activité qui saisit une direction (saisitDirection : le vent ou les vagues), la direction d'abord
// (:direction, puis :effacerDirection quand elle est connue) ; sinon :retour, qui referme le menu, pour qu'il ne s'ouvre
// jamais sur une ligne qui finit. Puis, avant le départ, :quitter, qui ferme l'application ; en session et en pause,
// :enregistrer et :supprimer, qui finissent la session puis ferment l'application. Pas de « Reprendre » : le haut droit
// reprend, et le retour ferme le menu.
function lignesDuMenu(etat as EtatSession, saisitDirection as Boolean, directionConnue as Boolean) as Array<Symbol> {
    var lignes = [] as Array<Symbol>;
    if (saisitDirection) {
        lignes.add(:direction);
        if (directionConnue) {
            lignes.add(:effacerDirection);
        }
    } else {
        lignes.add(:retour);
    }
    if (etat == AVANT_DEPART) {
        lignes.add(:quitter);
    } else {
        lignes.add(:enregistrer);
        lignes.add(:supprimer);
    }
    return lignes;
}

// Le menu de l'application (lignesDuMenu) : « Vent » ou « Vagues », avec la direction connue en sous-libellé,
// « Effacer le vent » ou « Effacer les vagues » quand elle est connue, ou « Retour » pour une activité qui ne saisit
// rien ; puis « Quitter » avant le départ, ou « Enregistrer » et « Supprimer » (sous-libellé « puis quitter ») en session
// et en pause. La session continue dessous tant que rien n'est choisi. focus : la ligne choisie à l'ouverture,
// :direction pour les vrais boutons (jamais une ligne qui finit) ; une ligne absente du menu le laisse sur la première,
// « Retour » sans direction. Un timer lancé s'y commande aussi (lignesDuMenuTimer).
function ouvrirMenu(enregistreur as Enregistreur, palette as Palette, focus as Symbol) as Void {
    montrerMenu(enregistreur, palette, focus, false);
}

// Le même, ouvert par le bas gauche de l'écran de choix de la pause.
function ouvrirMenuDuChoix(enregistreur as Enregistreur, palette as Palette) as Void {
    montrerMenu(enregistreur, palette, :direction, true);
}

function montrerMenu(enregistreur as Enregistreur, palette as Palette, focus as Symbol, depuisChoix as Boolean) as Void {
    enregistreur.effacerMessage();
    var activite = enregistreur.activiteCourante();
    var direction = enregistreur.directionSaisie();
    var lignes = lignesDuMenu(enregistreur.etat, activite.saisitDirection(), direction != null);
    var timer = enregistreur.timer.courant();
    if (timer != null && timer.actif()) {
        var reste = enregistreur.quelqueChoseEnPause() && (timer.etat == TIMER_COURT || enregistreur.enregistreVraiment() || enregistreur.timer.telephone == ENR_COURS);
        lignes = lignesDuMenuTimer(lignes, enregistreur.etat, depuisChoix, reste);
    }
    // « Tout mettre en pause », en tête, est ce qu'on vient chercher.
    var rang = lignes.indexOf(:tout) == 0 ? 0 : lignes.indexOf(focus);
    var menu = new WatchUi.Menu2({:title => Rez.Strings.TitreMenu, :focus => rang < 0 ? 0 : rang});
    for (var i = 0; i < lignes.size(); i++) {
        var id = lignes[i];
        if (id == :direction) {
            var sous = direction != null ? texteVent(direction) : WatchUi.loadResource(activite.texte(TEXTE_INCONNU)) as String;
            menu.addItem(new WatchUi.MenuItem(activite.texte(TEXTE_NOM), sous, id, null));
        } else if (id == :effacerDirection) {
            menu.addItem(new WatchUi.MenuItem(activite.texte(TEXTE_EFFACER), null, id, null));
        } else if (id == :quitter || id == :retour) {
            menu.addItem(new WatchUi.MenuItem(id == :quitter ? Rez.Strings.MenuQuitter : Rez.Strings.MenuRetour, null, id, null));
        } else if (id == :tout) {
            menu.addItem(new WatchUi.MenuItem(Rez.Strings.ToutEnPause, null, id, null));
        } else if (id == :timer) {
            menu.addItem(new WatchUi.MenuItem(Rez.Strings.TitreTimer, Rez.Strings.PasserArreter, id, null));
        } else if (id == :passer || id == :arreterTimer) {
            menu.addItem(new WatchUi.MenuItem(id == :passer ? Rez.Strings.TimerPasser : Rez.Strings.TimerArreter, null, id, null));
        } else {
            menu.addItem(new WatchUi.MenuItem(id == :enregistrer ? Rez.Strings.Enregistrer : Rez.Strings.Supprimer, Rez.Strings.PuisQuitter, id, null));
        }
    }
    WatchUi.pushView(menu, new MenuBoutons(enregistreur, palette), WatchUi.SLIDE_UP);
}

// Les choix du menu. Retour le referme, sans rien changer.
class MenuBoutons extends WatchUi.Menu2InputDelegate {

    hidden var _enregistreur as Enregistreur;
    hidden var _palette as Palette;

    function initialize(enregistreur as Enregistreur, palette as Palette) {
        Menu2InputDelegate.initialize();
        _enregistreur = enregistreur;
        _palette = palette;
    }

    function onSelect(choix as WatchUi.MenuItem) as Void {
        var id = choix.getId() as Symbol;
        // « Vent » ou « Vagues » : la saisie prend la place du menu ; le retour de la saisie ramène à l'écran d'où il
        // était ouvert.
        if (id == :direction) {
            var saisie = nouvelleSaisie(_enregistreur, _palette, false);
            WatchUi.switchToView(saisie[0], saisie[1], WatchUi.SLIDE_LEFT);
            return;
        }
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        choisirDansMenu(_enregistreur, id);
    }
}

// Un choix du menu, le menu déjà refermé (aussi appelé par la démonstration) : effacer la direction ; enregistrer,
// depuis la session en cours comme depuis la pause, puis l'application se ferme ; supprimer, après confirmation, puis
// l'application se ferme ; quitter, avant le départ, sans session à garder ; retour, rien (le menu est déjà refermé).
function choisirDansMenu(enregistreur as Enregistreur, id as Symbol) as Void {
    if (id == :effacerDirection) {
        enregistreur.effacerDirection();
    } else if (id == :enregistrer) {
        enregistreur.enregistrer();
    } else if (id == :supprimer) {
        var question = new WatchUi.Confirmation(WatchUi.loadResource(Rez.Strings.ConfirmerSuppression) as String);
        WatchUi.pushView(question, new SuppressionBoutons(enregistreur), WatchUi.SLIDE_UP);
    } else if (id == :timer) {
        ouvrirMenuTimer(enregistreur, false, false);
    } else if (id == :tout) {
        enregistreur.toutMettreEnPause();
        montrerLeTimer();
    } else if (id == :passer || id == :arreterTimer) {
        choisirDansMenuTimer(enregistreur, id == :passer ? CMD_PASSER : CMD_ARRETER, false);
    } else if (id == :quitter && enregistreur.etat == AVANT_DEPART) {
        // Menu resté ouvert pendant que le téléphone démarrait la session : il se referme sur elle, sans la couper.
        enregistreur.quitter();
    }
    WatchUi.requestUpdate();
}

// La confirmation de la suppression : oui supprime la session, non la laisse comme elle était, en cours ou en pause.
class SuppressionBoutons extends WatchUi.ConfirmationDelegate {

    hidden var _enregistreur as Enregistreur;

    function initialize(enregistreur as Enregistreur) {
        ConfirmationDelegate.initialize();
        _enregistreur = enregistreur;
    }

    function onResponse(reponse as WatchUi.Confirm) as Boolean {
        if (reponse == WatchUi.CONFIRM_YES) {
            _enregistreur.supprimer();
        }
        WatchUi.requestUpdate();
        return true;
    }
}
