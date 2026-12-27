package io.github.segneur.tracker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;

/** Messages de l'application de la montre : lecture, date, et choix de l'appareil. */
public class WatchHeartMessageTest {

    private static final long NOW = 1_798_201_700_400L;

    private static Map<String, Object> message(Object bpm, Object seconds) {
        Map<String, Object> map = new HashMap<>();
        map.put("t", "fc");
        map.put("b", bpm);
        map.put("s", seconds);
        return map;
    }

    @Test
    public void mesureRecenteDateeDeSaReception() {
        WatchHeartMessage read = WatchHeartMessage.read(message(142, (int) (NOW / 1000 - 4)), NOW);
        assertNotNull(read);
        assertEquals(142, read.bpm);
        assertEquals(NOW, read.timeMs);
        // Le SDK rend un entier long selon la valeur.
        assertEquals(142, WatchHeartMessage.read(message(142L, NOW / 1000), NOW).bpm);
    }

    @Test
    public void mesureResteeEnFileGardeSaDate() {
        long late = NOW / 1000 - 30;
        assertEquals(late * 1000, WatchHeartMessage.read(message(120, late), NOW).timeMs);
    }

    @Test
    public void horlogesEnDesaccordLaReception() {
        assertEquals(NOW, WatchHeartMessage.read(message(120, NOW / 1000 - 3600), NOW).timeMs);
        assertEquals(NOW, WatchHeartMessage.read(message(120, NOW / 1000 + 3600), NOW).timeMs);
    }

    @Test
    public void messageEtrangerIgnore() {
        assertNull(WatchHeartMessage.read(null, NOW));
        assertNull(WatchHeartMessage.read("fc", NOW));
        assertNull(WatchHeartMessage.read(new HashMap<>(), NOW));
        assertNull(WatchHeartMessage.read(message("142", NOW / 1000), NOW));
        assertNull(WatchHeartMessage.read(message(142, null), NOW));
        assertNull(WatchHeartMessage.read(message(0, NOW / 1000), NOW));
        assertNull(WatchHeartMessage.read(message(300, NOW / 1000), NOW));
        Map<String, Object> other = message(142, NOW / 1000);
        other.put("t", "ping");
        assertNull(WatchHeartMessage.read(other, NOW));
    }

    @Test
    public void seuleLaMontreChoisieEstLue() {
        assertTrue(WatchLink.isThisWatch("montre", "peu importe", null, false));
        assertFalse(WatchLink.isThisWatch("ceinture", "Instinct 3 - 45mm", "Instinct 3 - 45mm", false));
        assertTrue(WatchLink.isThisWatch(null, "instinct 3", "Instinct 3 - 45mm", false));
        assertFalse(WatchLink.isThisWatch(null, "HRM-Dual", "Instinct 3 - 45mm", false));
        assertFalse(WatchLink.isThisWatch(null, "", "Instinct 3 - 45mm", false));
        assertFalse(WatchLink.isThisWatch(null, "Instinct 3", null, false));
    }

    @Test
    public void uneMontreNonMarqueeEstReconnueParSonAppairage() {
        assertTrue(WatchLink.isThisWatch(null, "Montre de Tom", "Instinct 3 - 45mm", true));
        assertTrue(WatchLink.isThisWatch(null, null, null, true));
        // Marqué « Ceinture » : jamais, même appairé.
        assertFalse(WatchLink.isThisWatch("ceinture", "HRM-Dual", "Instinct 3 - 45mm", true));
    }

    @Test
    public void memeIdentifiantQueLeManifesteDeLaMontre() throws Exception {
        String manifest = new String(Files.readAllBytes(Paths.get("../../montre/manifest.xml")), StandardCharsets.UTF_8);
        assertTrue(manifest.contains("iq:application id=\"" + WatchLink.WATCH_APP_ID + "\""));
    }

    @Test
    public void lHeureRendueALaMontre() {
        java.util.Map<String, Object> bonjour = new java.util.HashMap<>();
        bonjour.put("t", "h");
        org.junit.Assert.assertNull(WatchLink.clockAnswer(bonjour, 0, 1_700_000_000_250L));
        bonjour.put("m", 1234);
        java.util.Map<String, Object> reponse = WatchLink.clockAnswer(bonjour, 0, 1_700_000_000_250L);
        org.junit.Assert.assertEquals(1234, reponse.get("m"));
        org.junit.Assert.assertEquals(java.util.Arrays.asList(1_700_000_000, 250), reponse.get("i"));
    }

    /** Le calcul de la montre (Horloge.lireTelephone) : l'heure rendue, tenue pour celle du milieu du trajet. */
    private static long ecartVuParLaMontre(Map<String, Object> reponse, int recueA) {
        List<?> heure = (List<?>) reponse.get("i");
        int depart = (Integer) reponse.get("m");
        return (Integer) heure.get(0) * 1000L + (Integer) heure.get(1) - depart - (recueA - depart) / 2;
    }

    @Test
    public void uneAttenteDansLaFileNeFaussePasLesHorloges() {
        // Demande partie à 1 000 au compteur de la montre, 200 ms de trajet dans chaque sens ; vraie heure : compteur + ecart.
        long ecart = 1_700_000_000_000L;
        Map<String, Object> bonjour = new HashMap<>();
        bonjour.put("m", 1000);
        assertEquals(ecart, ecartVuParLaMontre(WatchLink.clockAnswer(bonjour, 0, ecart + 1200), 1400));
        assertEquals(ecart, ecartVuParLaMontre(WatchLink.clockAnswer(bonjour, 3000, ecart + 4200), 4400));
    }

    @Test
    public void lHeurePasseDevantLeTimerQuiPasseDevantLesListes() {
        assertTrue(WatchLink.rank("h") < WatchLink.rank("tm"));
        assertEquals(WatchLink.rank("tm"), WatchLink.rank("ok"));
        assertTrue(WatchLink.rank("ok") < WatchLink.rank("cfg"));
    }
}
