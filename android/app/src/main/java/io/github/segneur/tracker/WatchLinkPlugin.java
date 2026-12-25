package io.github.segneur.tracker;

import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Messages avec l'application Tracker de la montre (WatchLink), pour la page : `message` à chaque message reçu, `send`
 * pour en envoyer un, `proposeOpening` pour que la montre propose de s'ouvrir. Le sens des messages est dans
 * src/recording/watchTimer.ts ; ici, seulement le passage d'un monde à l'autre.
 */
@CapacitorPlugin(name = "WatchLink")
public class WatchLinkPlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private WatchLink link;
    private final WatchLink.MessageListener listener = (message) -> main.post(() -> {
        JSObject data = new JSObject();
        data.put("message", JSONObject.wrap(message));
        notifyListeners("message", data);
    });

    /** Ouvre la liaison ; sans Garmin Connect ou sans montre, rien n'arrive jamais. */
    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            link = WatchLink.shared(getContext());
            link.startMessages(listener);
            call.resolve();
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        JSObject message = call.getObject("message");
        main.post(() -> {
            JSObject ret = new JSObject();
            ret.put("sent", link != null && message != null && link.send(toMap(message)));
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void proposeOpening(PluginCall call) {
        main.post(() -> {
            if (link != null) link.proposeOpening();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (link != null) link.releaseMessages(listener);
        super.handleOnDestroy();
    }

    /** Un objet de la page, en dictionnaires, listes, textes et entiers que le SDK de Garmin sait écrire. */
    static Map<String, Object> toMap(JSONObject object) {
        Map<String, Object> map = new HashMap<>();
        for (Iterator<String> keys = object.keys(); keys.hasNext(); ) {
            String key = keys.next();
            Object value = toWatch(object.opt(key));
            if (value != null) map.put(key, value);
        }
        return map;
    }

    private static Object toWatch(Object value) {
        if (value instanceof JSONObject) return toMap((JSONObject) value);
        if (value instanceof JSONArray) {
            JSONArray array = (JSONArray) value;
            List<Object> list = new ArrayList<>();
            for (int i = 0; i < array.length(); i++) list.add(toWatch(array.opt(i)));
            return list;
        }
        if (value instanceof Number) return ((Number) value).intValue();
        return value instanceof String ? value : null;
    }
}
