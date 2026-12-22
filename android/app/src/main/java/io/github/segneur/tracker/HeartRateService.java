package io.github.segneur.tracker;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

/**
 * Muscu (src/hooks/useRecorder.ts, lot I du 25/10) : une session sans GPS,
 * faite de la ceinture cardio seule. Sans le service GPS, rien ne tient
 * l'application au premier plan écran éteint ; ce service le fait, le temps
 * de la session, pour que la pile Bluetooth continue de livrer les mesures
 * (HeartRatePlugin) et la page de les garder.
 *
 * Type « appareil connecté » : la ceinture. Un verrou partiel garde le
 * processeur éveillé. Sa notification est celle de l'enregistrement, même
 * numéro, même canal, même base (RecordingNotifications) : le greffon la
 * récrit ensuite avec les chiffres du direct, comme celle du service GPS, et
 * Android garde son lien avec le service.
 */
public class HeartRateService extends Service {

    private static final String TAG = "TrackerCeinture";

    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";
    /** Garde (lot 248) : temps, en secondes, au bout duquel un service resté sans page s'arrête seul ; absent ou 0 : aucune garde. */
    static final String EXTRA_MAX_CLOSED_S = "maxClosedS";
    /** Notification laissée à l'arrêt par la garde, textes donnés par la page (le Java ne porte aucun texte) ; vide : aucune. */
    static final String EXTRA_STOPPED_TITLE = "stoppedTitle";
    static final String EXTRA_STOPPED_TEXT = "stoppedText";

    /**
     * Verrou tenu au plus ce temps quand la page n'a pas donné de garde (`EXTRA_MAX_CLOSED_S` absent ou 0) ; avec une
     * garde, le verrou court jusqu'à elle (12 h, `guardMaxClosedS`), une nuit de FC comprise. Renouvelé à chaque
     * démarrage par la page.
     */
    private static final long WAKE_TIMEOUT_MS = 6 * 60 * 60 * 1000L;

    /** Vrai de `onCreate` à `onDestroy` (garde des écritures de l'ordinateur, ForegroundWork). */
    private static volatile boolean running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wakeLock;
    /** Garde application fermée : durée donnée par la page au dernier démarrage, et échéance (horloge qui compte le sommeil) ; -1 : page là. */
    private long maxClosedMs = 0;
    private long closedDeadline = -1;
    private String stoppedTitle = "";
    private String stoppedText = "";
    private final Runnable closedCheck = this::checkClosedStop;

    /** Vrai tant que le service tourne. */
    static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        RecordingNotifications.ensureChannel(this);
        // Au premier plan dans les 5 s qui suivent startForegroundService, quoi qu'il arrive.
        Notification notification = RecordingNotifications.ongoingBuilder(
            this, title != null ? title : "Tracker enregistre", text != null ? text : ""
        ).build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(RecordingNotificationPlugin.NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            } else {
                startForeground(RecordingNotificationPlugin.NOTIFICATION_ID, notification);
            }
        } catch (RuntimeException e) {
            // Android 14 et plus : refusé sans la permission Bluetooth (le greffon la vérifie avant). Pas de service, pas de plantage.
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent == null) {
            // Relancé par le système sans demande : la page n'est plus là pour garder les mesures.
            stopSelf();
            return START_NOT_STICKY;
        }
        // Démarré par la page : elle est là (ou revenue), la garde de la fermeture repart de zéro à la prochaine fermeture.
        maxClosedMs = Math.max(0, intent.getLongExtra(EXTRA_MAX_CLOSED_S, 0)) * 1000L;
        String stopped = intent.getStringExtra(EXTRA_STOPPED_TITLE);
        stoppedTitle = stopped != null ? stopped : "";
        String stoppedBody = intent.getStringExtra(EXTRA_STOPPED_TEXT);
        stoppedText = stoppedBody != null ? stoppedBody : "";
        cancelClosedStop();
        holdWakeLock();
        return START_NOT_STICKY;
    }

    /**
     * Balayée hors des applications récentes (`stopWithTask` vaut faux par défaut : le service reste) : la ceinture est
     * lâchée avec la page, il ne reste que la notification et le verrou. Une séance de muscu oubliée ne les tient pas
     * sans fin : au bout de `maxClosedMs` sans que la page revienne, le service s'arrête seul (même garde de 12 h que
     * celle de l'enregistrement avec position, `guardMaxClosedS`).
     */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (maxClosedMs <= 0) return;
        closedDeadline = SystemClock.elapsedRealtime() + maxClosedMs;
        handler.removeCallbacks(closedCheck);
        handler.postDelayed(closedCheck, maxClosedMs);
    }

    private void cancelClosedStop() {
        closedDeadline = -1;
        handler.removeCallbacks(closedCheck);
    }

    /** L'échéance se compte sur l'horloge qui avance téléphone endormi : un délai de `Handler` s'arrête avec lui. */
    private void checkClosedStop() {
        if (closedDeadline < 0) return;
        long left = closedDeadline - SystemClock.elapsedRealtime();
        if (left > 0) {
            handler.postDelayed(closedCheck, left);
            return;
        }
        Log.w(TAG, "Arrêt par la garde : application fermée depuis " + (maxClosedMs / 1000) + " s");
        if (!stoppedTitle.isEmpty()) RecordingService.postStoppedNotification(this, stoppedTitle, stoppedText);
        stopSelf();
    }

    /**
     * Verrou partiel, posé à chaque démarrage par la page, jusqu'à la garde reçue (`maxClosedMs`, 12 h) : une nuit de
     * FC sur batterie dure plus de 6 h (lot 313). Sans garde reçue, `WAKE_TIMEOUT_MS`.
     */
    private void holdWakeLock() {
        if (wakeLock == null) {
            PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
            if (power == null) return;
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Tracker:muscu");
            wakeLock.setReferenceCounted(false);
        }
        wakeLock.acquire(maxClosedMs > 0 ? maxClosedMs : WAKE_TIMEOUT_MS);
    }

    @Override
    public void onDestroy() {
        running = false;
        cancelClosedStop();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
