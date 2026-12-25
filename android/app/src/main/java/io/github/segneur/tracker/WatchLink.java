package io.github.segneur.tracker;

import android.content.Context;
import android.util.Log;
import com.garmin.android.connectiq.ConnectIQ;
import com.garmin.android.connectiq.IQApp;
import com.garmin.android.connectiq.IQDevice;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Liaison avec l'application Tracker de la montre Garmin, par le SDK compagnon de Garmin et l'application Garmin
 * Connect du téléphone : la montre coupe sa diffusion cardiaque dès que notre application s'y ouvre, elle envoie donc
 * sa fréquence par message. Sens montre → téléphone seulement, mode ordinaire (le mode « service lié » du SDK 2.4.0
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

    private static WatchLink instance;

    private final Context context;
    /** Le greffon de l'activité en cours, ou `null`. */
    private Listener listener;
    private final IQApp app = new IQApp(WATCH_APP_ID);
    private ConnectIQ connectIq;
    /** Vrai entre la demande d'ouverture du SDK et son échec ou son arrêt. */
    private boolean opened = false;
    private boolean ready = false;
    /** Noms des montres connues de Garmin Connect. */
    private final List<String> watchNames = new ArrayList<>();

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

    private void received(IQDevice watch, IQApp from, List<Object> messages, ConnectIQ.IQMessageStatus status) {
        Listener current = listener;
        if (status != ConnectIQ.IQMessageStatus.SUCCESS || messages == null) {
            Log.d(TAG, "message de l'application de la montre illisible : " + status);
            return;
        }
        if (current == null) return;
        long nowMs = System.currentTimeMillis();
        String name = watch == null ? null : watch.getFriendlyName();
        for (Object content : messages) {
            WatchHeartMessage message = WatchHeartMessage.read(content, nowMs);
            if (message != null) current.onHeartRate(name, message);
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
