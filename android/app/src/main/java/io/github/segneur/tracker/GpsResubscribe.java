package io.github.segneur.tracker;

/**
 * Quand le service d'enregistrement doit retirer puis refaire son inscription au GPS.
 *
 * Une inscription faite localisation coupée reste inactive sur certains téléphones quand la localisation revient :
 * le système ne lui envoie ni position ni retour du fournisseur, alors que les autres inscriptions repartent. Le
 * service guette donc lui-même le retour de la localisation et refait son inscription à chaque passage de coupée à
 * allumée, sauf si une position est déjà arrivée entre-temps (l'inscription marche, la refaire ferait reprendre au
 * GPS sa recherche).
 *
 * « Réessayer » du GPS la refait aussi, localisation allumée, tant qu'aucune position n'est arrivée depuis le départ :
 * un GPS qui a déjà donné une position et s'est tu relève de la relance (GpsRestart). Sauf quand la recherche vit
 * (lot 384) : des satellites sont entendus, aucun ne sert encore à une position, et l'inscription a été faite
 * localisation allumée, sans coupure depuis, il y a moins de `SEARCH_KEPT_FOR_MS`. La refaire arrêterait le moteur du
 * GPS, qui reprendrait de zéro. Au moindre doute (aucun satellite entendu, état trop ancien, position calculée que
 * l'inscription n'a pas reçue, coupure vue, recherche trop longue), elle est refaite.
 *
 * Machine pure, sans API d'Android, sur l'horloge monotone du téléphone : le service lui passe l'état de la
 * localisation qu'il lit, chaque position reçue et chaque appui sur « Réessayer », et refait l'inscription quand elle
 * rend vrai (GpsResubscribeTest).
 */
final class GpsResubscribe {

    /** Aucune recherche vue. */
    static final long NEVER = -1L;

    /** Durée de validité d'un état des satellites, qui vient une fois par seconde environ : au-delà, le GPS est muet. */
    static final long SEARCH_SEEN_FOR_MS = 5_000L;

    /**
     * Durée pendant laquelle une recherche qui entend des satellites est gardée, depuis la dernière inscription. Bien
     * plus que les 30 s environ d'écoute continue qu'il faut par satellite sans données d'aide ; au-delà, un GPS qui
     * n'a rien calculé peut être bloqué, et un appui a le droit de le relancer, une fois par tranche de cette durée.
     */
    static final long SEARCH_KEPT_FOR_MS = 5 * 60_000L;

    private boolean locationOn;
    /** L'inscription en cours a été faite localisation allumée, et aucune coupure n'a été vue depuis. */
    private boolean registeredOn;
    /** Instant de la dernière inscription, première comprise. */
    private long registeredAtMs;
    private boolean fixSinceStart = false;

    /** `locationOn` : état de la localisation du téléphone au moment de la première inscription, faite à `nowMs`. */
    GpsResubscribe(boolean locationOn, long nowMs) {
        this.locationOn = locationOn;
        this.registeredOn = locationOn;
        this.registeredAtMs = nowMs;
    }

    /**
     * Heure du dernier état des satellites où le GPS cherchait, après un nouvel état reçu à `nowMs` : `heard`
     * satellites entendus (un signal reçu, pas seulement attendus dans le ciel), `used` servant à une position. Un
     * satellite qui sert dit que le GPS a sa position : il ne cherche plus, et une inscription qui n'a rien reçu est
     * à refaire.
     */
    static long searchSeen(long previousMs, int heard, int used, long nowMs) {
        if (used > 0) return NEVER;
        return heard > 0 ? nowMs : previousMs;
    }

    /** Le GPS cherche encore à `nowMs`, d'après l'heure rendue par `searchSeen`. */
    static boolean searchAlive(long seenAtMs, long nowMs) {
        return seenAtMs != NEVER && nowMs - seenAtMs < SEARCH_SEEN_FOR_MS;
    }

    /** Une position reçue, preuve que l'inscription marche et que la localisation est allumée. */
    void onFix() {
        fixSinceStart = true;
        locationOn = true;
    }

    /**
     * Coupure dite à l'inscription elle-même (`onProviderDisabled`) : « Réessayer » la refera, même si l'avis général
     * de la coupure ou du retour se perd.
     */
    void onProviderDisabled() {
        registeredOn = false;
    }

    /** La localisation du téléphone a changé d'état à `nowMs` (`on` : allumée) : vrai s'il faut refaire l'inscription. */
    boolean onLocationMode(boolean on, long nowMs) {
        boolean back = on && !locationOn;
        locationOn = on;
        if (!on) registeredOn = false;
        if (back) registered(nowMs);
        return back;
    }

    /**
     * Appui sur « Réessayer » du GPS à `nowMs`, localisation lue `on`, `searchAlive` si des satellites viennent d'être
     * entendus sans position : vrai s'il faut refaire l'inscription.
     */
    boolean onRetry(boolean on, boolean searchAlive, long nowMs) {
        locationOn = on;
        if (!on) registeredOn = false;
        boolean kept = searchAlive && registeredOn && nowMs - registeredAtMs < SEARCH_KEPT_FOR_MS;
        boolean again = on && !fixSinceStart && !kept;
        if (again) registered(nowMs);
        return again;
    }

    /** Le service refait l'inscription à `nowMs`, localisation allumée. */
    private void registered(long nowMs) {
        registeredOn = true;
        registeredAtMs = nowMs;
    }
}
