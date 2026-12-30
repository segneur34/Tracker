package io.github.segneur.tracker;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * La réinscription au GPS : au retour de la localisation, et sur « Réessayer » tant qu'aucune position n'est arrivée
 * depuis le départ, localisation allumée, sauf si la recherche vit depuis moins de 5 min (lot 384).
 */
public class GpsResubscribeTest {

    /** Instant de la première inscription, sur l'horloge monotone. */
    private static final long T0 = 1_000_000L;

    @Test
    public void departLocalisationCoupeePuisRallumee() {
        GpsResubscribe resubscribe = new GpsResubscribe(false, T0);
        assertFalse("Encore coupée : rien ne viendrait.", resubscribe.onLocationMode(false, T0));
        assertTrue("Rallumée : l'inscription faite coupée est refaite.", resubscribe.onLocationMode(true, T0));
        assertFalse("Un second avis du même retour ne la refait pas.", resubscribe.onLocationMode(true, T0));
    }

    @Test
    public void coupureEnCoursDeRoute() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        resubscribe.onFix();
        assertFalse(resubscribe.onLocationMode(false, T0));
        assertTrue("Chaque retour de la localisation refait l'inscription.", resubscribe.onLocationMode(true, T0));
        assertFalse(resubscribe.onLocationMode(false, T0));
        assertTrue(resubscribe.onLocationMode(true, T0));
    }

    @Test
    public void positionArriveeAvantLAvisDuRetour() {
        GpsResubscribe resubscribe = new GpsResubscribe(false, T0);
        resubscribe.onFix();
        assertFalse("L'inscription marche déjà : la refaire ferait reprendre la recherche.", resubscribe.onLocationMode(true, T0));
    }

    @Test
    public void reessayerSansPositionDepuisLeDepart() {
        GpsResubscribe resubscribe = new GpsResubscribe(false, T0);
        assertFalse("Localisation coupée : rien ne viendrait.", resubscribe.onRetry(false, false, T0));
        assertTrue(resubscribe.onRetry(true, false, T0));
        assertTrue("GPS muet : chaque appui la refait, tant qu'aucune position n'est arrivée.", resubscribe.onRetry(true, false, T0));
        assertFalse("Refaite localisation allumée, des satellites entendus : la recherche continue.", resubscribe.onRetry(true, true, T0));
    }

    @Test
    public void reessayerGardeUneRechercheQuiVit() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        assertFalse("Satellites entendus : la refaire ferait reprendre la recherche de zéro.", resubscribe.onRetry(true, true, T0));
        assertFalse(resubscribe.onRetry(true, true, T0));
        assertTrue("Plus aucun satellite entendu : elle est refaite.", resubscribe.onRetry(true, false, T0));
    }

    @Test
    public void reessayerRelanceUneRechercheTropLongue() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        assertFalse("4 min 59 : la recherche continue.", resubscribe.onRetry(true, true, T0 + 299_000));
        long again = T0 + 300_000;
        assertTrue("5 min sans position malgré les satellites : elle est refaite.", resubscribe.onRetry(true, true, again));
        assertFalse("Appui juste après : la nouvelle recherche a ses 5 min.", resubscribe.onRetry(true, true, again + 1_000));
        assertFalse(resubscribe.onRetry(true, true, again + 299_000));
        assertTrue(resubscribe.onRetry(true, true, again + 300_000));
    }

    @Test
    public void rechercheTropLongueCompteeDeLaDerniereInscription() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        assertFalse(resubscribe.onLocationMode(false, T0 + 200_000));
        long back = T0 + 240_000;
        assertTrue(resubscribe.onLocationMode(true, back));
        assertFalse("Refaite au retour de la localisation : le compte repart de là.", resubscribe.onRetry(true, true, T0 + 300_000));
        assertFalse(resubscribe.onRetry(true, true, back + 299_000));
        assertTrue(resubscribe.onRetry(true, true, back + 300_000));
    }

    @Test
    public void rechercheTropLongueSansEffetApresUnePosition() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        resubscribe.onFix();
        assertFalse(resubscribe.onRetry(true, true, T0 + 600_000));
    }

    @Test
    public void reessayerRefaitUneInscriptionFaiteLocalisationCoupee() {
        // Le cas d'origine : inscription inactive, avis du retour jamais reçu, satellites entendus par une autre écoute.
        GpsResubscribe resubscribe = new GpsResubscribe(false, T0);
        assertTrue(resubscribe.onRetry(true, true, T0));
        assertFalse("Refaite une fois, saine : gardée ensuite.", resubscribe.onRetry(true, true, T0));
    }

    @Test
    public void reessayerApresUneCoupurePuisSonRetour() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        assertFalse(resubscribe.onLocationMode(false, T0));
        assertTrue("Retour vu : l'inscription est refaite d'elle-même.", resubscribe.onLocationMode(true, T0));
        assertFalse("Refaite localisation allumée : gardée.", resubscribe.onRetry(true, true, T0));
        assertFalse(resubscribe.onLocationMode(false, T0));
        assertTrue("Coupure vue, retour jamais dit : l'appui la refait.", resubscribe.onRetry(true, true, T0));
    }

    @Test
    public void reessayerApresUneCoupureDiteALInscriptionSeule() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        resubscribe.onProviderDisabled();
        assertTrue("L'avis général s'est perdu : l'inscription n'est plus tenue pour saine.", resubscribe.onRetry(true, true, T0));
        assertFalse(resubscribe.onRetry(true, true, T0));
    }

    @Test
    public void reessayerApresUnePositionLaisseLaRelance() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        resubscribe.onFix();
        assertFalse("Un GPS tu après une position relève de la relance, pas de la réinscription.", resubscribe.onRetry(true, false, T0));
    }

    @Test
    public void reessayerLitLEtatDeLaLocalisation() {
        GpsResubscribe resubscribe = new GpsResubscribe(true, T0);
        assertFalse(resubscribe.onRetry(false, true, T0));
        assertTrue("Coupée à l'appui, puis rallumée : le retour est vu.", resubscribe.onLocationMode(true, T0));
    }

    @Test
    public void rechercheVivanteDApresLesSatellites() {
        long seen = GpsResubscribe.NEVER;
        assertFalse("Aucun état reçu.", GpsResubscribe.searchAlive(seen, 1_000));
        seen = GpsResubscribe.searchSeen(seen, 0, 0, 1_000);
        assertFalse("Aucun signal, même satellites attendus : GPS muet.", GpsResubscribe.searchAlive(seen, 1_000));
        seen = GpsResubscribe.searchSeen(seen, 3, 0, 2_000);
        assertTrue(GpsResubscribe.searchAlive(seen, 2_000));
        // Un état sans signal ne prolonge rien ; l'état d'avant vaut encore un peu.
        seen = GpsResubscribe.searchSeen(seen, 0, 0, 5_000);
        assertTrue(GpsResubscribe.searchAlive(seen, 2_000 + GpsResubscribe.SEARCH_SEEN_FOR_MS - 1));
        assertFalse(GpsResubscribe.searchAlive(seen, 2_000 + GpsResubscribe.SEARCH_SEEN_FOR_MS));
    }

    @Test
    public void positionCalculeeSansNousParvenir() {
        long seen = GpsResubscribe.searchSeen(GpsResubscribe.NEVER, 8, 0, 1_000);
        seen = GpsResubscribe.searchSeen(seen, 8, 5, 2_000);
        assertFalse("Le GPS a sa position, l'inscription n'a rien reçu : elle est à refaire.", GpsResubscribe.searchAlive(seen, 2_000));
    }
}
