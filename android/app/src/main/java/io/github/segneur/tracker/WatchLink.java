package io.github.segneur.tracker;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import com.garmin.android.connectiq.ConnectIQ;
import com.garmin.android.connectiq.IQApp;
import com.garmin.android.connectiq.IQDevice;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Liaison avec l'application Tracker de la montre Garmin, par le SDK compagnon de Garmin et l'application Garmin
 * Connect du téléphone : la montre coupe sa diffusion cardiaque dès que notre application s'y ouvre, elle envoie donc
 * sa fréquence par message. Le timer de fractionné, les activités et les séances passent dans les deux sens
 * (WatchLinkPlugin, src/hooks/watchTimer.ts). Mode ordinaire (le mode « service lié » du SDK 2.4.0
 * n'apporte rien : défaut CIQQA-4631). Voies essayées et limites : docs/montre/LIAISON.md.
 *
 * Tout est au mieux : sans Garmin Connect, sans montre ou en échec, une ligne au journal (`adb logcat -s TrackerHR`),
 * jamais une erreur pour l'enregistrement.
 *
 * Une seule liaison par processus (`shared`), que l'activité recréée reprend : le SDK est lui-même unique, et une
 * seconde ouverture sur la première ne serait jamais annoncée prête, les messages allant encore à l'ancienne activité.
 * Chaque greffon s'y inscrit (`start`) et s'en retire (`release`). À appeler sur le fil principal, où le SDK rend aussi ses réponses.
 */
final class WatchLink {

    /** Identifiant de l'application de la montre (montre/manifest.xml). */
    static final String WATCH_APP_ID = "ca51acc9b223bafeafccf65846f38143";
    private static final String TAG = "TrackerHR";

    interface Listener {
        /** Une fréquence reçue ; `watchName` : le nom de la montre dans Garmin Connect. */
        void onHeartRate(String watchName, WatchHeartMessage message);
    }

    /** Un message de l'application de la montre autre que la fréquence, tel que reçu. */
    interface MessageListener {
        void onMessage(Map<?, ?> message);
    }

    private static WatchLink instance;

    private final Context context;
    /** Le greffon de l'activité en cours, ou `null`. */
    private Listener listener;
    private MessageListener messageListener;
    /** La montre qui a parlé en dernier : les messages vont à elle ; `null` : à toutes les montres connues. */
    private IQDevice lastWatch;
    private final IQApp app = new IQApp(WATCH_APP_ID);
    private ConnectIQ connectIq;
    /** Vrai entre la demande d'ouverture du SDK et son échec ou son arrêt. */
    private boolean opened = false;
    private boolean ready = false;
    /** Noms des montres connues de Garmin Connect. */
    private final List<String> watchNames = new ArrayList<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final WatchOutbox outbox = new WatchOutbox(
        (ms, task) -> main.postDelayed(task, ms),
        (key) -> Log.d(TAG, "message " + key + " : aucun état rendu, le suivant part")
    );

    private WatchLink(Context context) {
        this.context = context.getApplicationContext();
    }

    static synchronized WatchLink shared(Context context) {
        if (instance == null) instance = new WatchLink(context);
        return instance;
    }

    /** Les mesures vont désormais à `next` ; ouvre la liaison, ou reprend l'écoute des montres connues si elle l'est déjà. */
    void start(Listener next) {
        listener = next;
        open();
    }

    /** Les autres messages de la montre vont à `next`. */
    void startMessages(MessageListener next) {
        messageListener = next;
        open();
    }

    void releaseMessages(MessageListener old) {
        if (messageListener == old) messageListener = null;
    }

    private void open() {
        try {
            if (opened) {
                if (ready) listen();
                return;
            }
            opened = true;
            connectIq = ConnectIQ.getInstance(context, ConnectIQ.IQConnectType.WIRELESS);
            connectIq.initialize(context, false, new ConnectIQ.ConnectIQListener() {
                @Override
                public void onSdkReady() {
                    // Aussi après un arrêt : Garmin Connect relancé par Android, le SDK s'y relie seul.
                    opened = true;
                    ready = true;
                    listen();
                }

                @Override
                public void onInitializeError(ConnectIQ.IQSdkErrorStatus status) {
                    opened = false;
                    Log.d(TAG, "liaison avec l'application de la montre impossible : " + status);
                }

                @Override
                public void onSdkShutDown() {
                    opened = false;
                    ready = false;
                }
            });
        } catch (Exception | LinkageError e) {
            opened = false;
            Log.d(TAG, "liaison avec l'application de la montre en échec : " + e);
        }
    }

    /** `old` n'écoute plus ; sans effet si un autre l'a déjà remplacé. */
    void release(Listener old) {
        if (listener == old) listener = null;
    }

    /** S'abonne aux messages de l'application sur chaque montre connue de Garmin Connect ; un nouvel abonnement remplace l'ancien. */
    private void listen() {
        try {
            List<IQDevice> watches = connectIq.getKnownDevices();
            int count = watches == null ? 0 : watches.size();
            Log.d(TAG, "liaison avec l'application de la montre prête, montres connues : " + count);
            if (watches == null) return;
            watchNames.clear();
            for (IQDevice watch : watches) {
                watchNames.add(watch.getFriendlyName());
                connectIq.registerForAppEvents(watch, app, this::received);
            }
        } catch (Exception | LinkageError e) {
            Log.d(TAG, "écoute de l'application de la montre en échec : " + e);
        }
    }

    private List<IQDevice> targets() throws Exception {
        if (!ready) return new ArrayList<>();
        if (lastWatch != null) return Arrays.asList(lastWatch);
        List<IQDevice> known = connectIq.getKnownDevices();
        return known == null ? new ArrayList<>() : known;
    }

    /**
     * Confie un message à la file des envois (WatchOutbox) ; vrai s'il y a une montre à qui l'envoyer. L'application
     * fermée ne le reçoit qu'à son ouverture.
     */
    boolean send(Map<String, Object> message) {
        return send(String.valueOf(message.get("t")), () -> message);
    }

    /** `content` est fait au moment où le message part. */
    private boolean send(String type, Supplier<Map<String, Object>> content) {
        boolean queued = false;
        try {
            for (IQDevice watch : targets()) {
                outbox.add(type + " " + watch.getDeviceIdentifier(), rank(type), (done) -> transmit(watch, type, content.get(), done));
                queued = true;
            }
        } catch (Exception | LinkageError e) {
            Log.d(TAG, "envoi à la montre en échec : " + e);
        }
        return queued;
    }

    /** L'heure passe devant, elle cale les deux horloges ; les listes (« cfg »), longues et sans hâte, après le timer. */
    static int rank(String type) {
        return "h".equals(type) ? 0 : "cfg".equals(type) ? 2 : 1;
    }

    private void transmit(IQDevice watch, String type, Map<String, Object> message, Runnable done) {
        try {
            connectIq.sendMessage(watch, app, message, (to, from, status) -> {
                boolean remitted = status == ConnectIQ.IQMessageStatus.SUCCESS;
                if ("cfg".equals(type)) Log.d(TAG, "listes " + message.get("v") + (message.containsKey("p") ? "" : " (confirmées)") + " pour la montre : " + status);
                else if (!remitted) Log.d(TAG, "message " + type + " non remis à la montre : " + status);
                done.run();
            });
        } catch (Exception | LinkageError e) {
            Log.d(TAG, "envoi de " + type + " à la montre en échec : " + e);
            done.run();
        }
    }

    /** Propose sur la montre d'ouvrir l'application : elle pose la question, rien ne s'ouvre sans accord. */
    void proposeOpening() {
        try {
            for (IQDevice watch : targets()) {
                connectIq.openApplication(watch, app, (to, from, status) -> Log.d(TAG, "ouverture proposée sur la montre : " + status));
            }
        } catch (Exception | LinkageError e) {
            Log.d(TAG, "ouverture sur la montre en échec : " + e);
        }
    }

    /**
     * L'heure du téléphone, en réponse au « bonjour » de la montre, qui en déduit l'écart entre les deux horloges : rendue
     * ici, sans passer par la page, pour perdre le moins de temps. `heldMs` : ce que la réponse a attendu ici avant de
     * partir ; ajouté au compteur de la montre (`m`), qu'elle tient pour l'instant de sa demande, il ne fausse pas le trajet.
     */
    static Map<String, Object> clockAnswer(Map<?, ?> hello, long heldMs, long nowMs) {
        Object at = hello.get("m");
        if (!(at instanceof Number)) return null;
        Map<String, Object> answer = new HashMap<>();
        answer.put("t", "h");
        answer.put("m", ((Number) at).intValue() + (int) heldMs);
        answer.put("i", Arrays.asList((int) (nowMs / 1000), (int) (nowMs % 1000)));
        return answer;
    }

    private void received(IQDevice watch, IQApp from, List<Object> messages, ConnectIQ.IQMessageStatus status) {
        Listener current = listener;
        if (status != ConnectIQ.IQMessageStatus.SUCCESS || messages == null) {
            Log.d(TAG, "message de l'application de la montre illisible : " + status);
            return;
        }
        if (watch != null) lastWatch = watch;
        long nowMs = System.currentTimeMillis();
        String name = watch == null ? null : watch.getFriendlyName();
        for (Object content : messages) {
            WatchHeartMessage message = WatchHeartMessage.read(content, nowMs);
            if (message != null) {
                if (current != null) current.onHeartRate(name, message);
                continue;
            }
            if (!(content instanceof Map) || "fc".equals(((Map<?, ?>) content).get("t"))) continue;
            Map<?, ?> map = (Map<?, ?>) content;
            if ("h".equals(map.get("t")) && map.get("m") instanceof Number) {
                long receivedMs = SystemClock.elapsedRealtime();
                send("h", () -> clockAnswer(map, SystemClock.elapsedRealtime() - receivedMs, System.currentTimeMillis()));
            }
            if (messageListener != null) messageListener.onMessage(map);
        }
    }

    /** Vrai si l'appareil cardio choisi est l'une des montres connues de Garmin Connect. */
    boolean knows(String kind, String chosenName, boolean paired) {
        for (String watchName : watchNames) {
            if (isThisWatch(kind, chosenName, watchName, paired)) return true;
        }
        return false;
    }

    /**
     * Vrai si l'appareil cardio choisi est cette montre : marqué « Montre » dans Réglages (`kind`) ; ou, non marqué, s'il
     * est appairé au téléphone (`paired` : Garmin Connect appaire la montre, Tracker n'appaire jamais une ceinture) ou porte
     * le nom que Garmin Connect donne à la montre (la diffusion en garde parfois le début seul ; ne suffisait pas le 25/12).
     * Un appareil marqué « Ceinture » ne l'est jamais : ceinture et poignet ne se mêlent pas (décision du 22/12). Limite :
     * une ceinture appairée à la main dans Android et non marquée passerait pour la montre.
     */
    static boolean isThisWatch(String kind, String chosenName, String watchName, boolean paired) {
        if (kind != null) return "montre".equals(kind);
        if (paired) return true;
        if (chosenName == null || watchName == null) return false;
        String chosen = chosenName.trim().toLowerCase(Locale.ROOT);
        String watch = watchName.trim().toLowerCase(Locale.ROOT);
        return !chosen.isEmpty() && !watch.isEmpty() && (watch.startsWith(chosen) || chosen.startsWith(watch));
    }
}
