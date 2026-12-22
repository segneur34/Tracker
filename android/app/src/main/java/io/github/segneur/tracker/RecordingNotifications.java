package io.github.segneur.tracker;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.os.Build;
import androidx.core.app.NotificationCompat;

/**
 * Notification de l'enregistrement construite une seule fois (lot 313) : son canal, l'ouverture de l'application à
 * son toucher, et la base de la notification permanente. Trois appelants la partagent, sur le même numéro et le même
 * canal (RecordingService.NOTIFICATION_ID, CHANNEL_ID) : le service de position (RecordingService), celui de la
 * ceinture seule (HeartRateService : muscu, FC de nuit) et le greffon qui la récrit avec les chiffres du direct
 * (RecordingNotificationPlugin, qui y ajoute ses lignes et son chrono).
 */
final class RecordingNotifications {

    /**
     * Nom du canal quand la ressource ne se lit pas (contexte sans ressources des essais Robolectric) : le même texte
     * que la ressource, celui qu'écrivait HeartRateService avant le lot 313. Au téléphone, la ressource se lit toujours.
     */
    static final String CHANNEL_NAME_FALLBACK = "Enregistrement";

    private RecordingNotifications() {
    }

    /**
     * Crée le canal de la notification, ou rafraîchit son nom s'il existe (Android garde alors ses réglages : son,
     * vibration, écran verrouillé). Le même que celui du greffon de position d'avant ; nom en ressource
     * (recording_notification_channel_name).
     */
    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            RecordingService.CHANNEL_ID,
            channelName(context),
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.enableLights(false);
        channel.enableVibration(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    /** Nom du canal, montré par les réglages d'Android : la ressource, sinon `CHANNEL_NAME_FALLBACK`. */
    private static String channelName(Context context) {
        try {
            return context.getString(R.string.recording_notification_channel_name);
        } catch (Resources.NotFoundException e) {
            return CHANNEL_NAME_FALLBACK;
        }
    }

    /** Toucher la notification ramène l'application, sans en ouvrir une seconde. */
    static PendingIntent openApp(Context context) {
        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /**
     * Base de la notification permanente de l'enregistrement, lisible écran verrouillé, sans bouton (« Arrêter » se
     * tient dans l'application) : silencieuse, affichée sans le délai qu'Android 12 et plus laisse à un service au
     * premier plan, sans heure. L'appelant peut y ajouter un style ou un chrono avant de la construire.
     */
    static NotificationCompat.Builder ongoingBuilder(Context context, String title, String text) {
        return new NotificationCompat.Builder(context, RecordingService.CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openApp(context))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
    }
}
