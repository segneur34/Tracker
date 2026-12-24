package io.github.segneur.tracker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.json.JSONException;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/**
 * Nombres que la page donne aux greffons (lot 338) : une heure en millisecondes dépasse un int, et le JSON d'Android la
 * livre en Long. `getDouble` de Capacitor la rendait nulle : la notification de l'enregistrement n'avait ni durée ni
 * décompte.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PluginNumberTest {

    private static final String CHRONO = "chronoMs";
    private static final long INSTANT_MS = 1_798_000_000_000L;

    /** Appel tel que le pont le construit : le texte JSON de la page, relu par Android. */
    private static PluginCall call(String json) throws JSONException {
        return new PluginCall(null, "RecordingNotification", "1", "show", new JSObject(json));
    }

    private static Double read(String value) throws JSONException {
        return RecordingPlugin.number(call("{\"" + CHRONO + "\":" + value + "}"), CHRONO);
    }

    @Test
    public void uneHeureEnMillisecondesEstLueEnEntier() throws JSONException {
        assertEquals(INSTANT_MS, read(Long.toString(INSTANT_MS)).longValue());
        // Le défaut d'origine : ce que lisait la notification.
        assertNull(call("{\"" + CHRONO + "\":" + INSTANT_MS + "}").getDouble(CHRONO));
    }

    @Test
    public void unEntierCourtEtUnNombreAVirguleAussi() throws JSONException {
        assertEquals(1000.0, read("1000"), 0);
        assertEquals(2.5, read("2.5"), 0);
    }

    @Test
    public void nulOuAbsentOuTexteNEstPasUnNombre() throws JSONException {
        assertNull(read("null"));
        assertNull(read("\"" + INSTANT_MS + "\""));
        assertNull(RecordingPlugin.number(call("{}"), CHRONO));
    }
}
