package io.github.segneur.tracker;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Intent;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLooper;

/**
 * Application balayée (lot 248) : la notification du compteur d'intervalles se lit écran verrouillé dès que le service
 * de position a repris celle de l'enregistrement, et le service de la ceinture seule (muscu) s'arrête seul au bout du
 * temps que la page lui a donné.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ClosedAppServicesTest {

    /** Services construits par l'essai : détruits à la fin, `HeartRateService.running` est un état de tout le processus. */
    private final List<ServiceController<HeartRateService>> built = new ArrayList<>();

    private HeartRateService started(long maxClosedS) {
        ServiceController<HeartRateService> controller = Robolectric.buildService(HeartRateService.class, keepAlive(maxClosedS));
        built.add(controller);
        return controller.create().startCommand(0, 1).get();
    }

    @After
    public void nothingLeft() throws Exception {
        for (ServiceController<HeartRateService> controller : built) controller.destroy();
        Field live = RecordingService.class.getDeclaredField("live");
        live.setAccessible(true);
        live.set(null, null);
        setShown(false);
    }

    private static void setShown(boolean value) throws Exception {
        Field shown = RecordingNotificationPlugin.class.getDeclaredField("shown");
        shown.setAccessible(true);
        shown.set(null, value);
    }

    @Test
    public void laNotificationDuCompteurSeCacheTantQueLaPageEcritCelleDeLEnregistrement() throws Exception {
        setShown(true);
        assertTrue(RecordingNotificationPlugin.isShown());
    }

    @Test
    public void laNotificationDuCompteurSeLitDesQueLeServiceReprendCelleDeLEnregistrement() throws Exception {
        setShown(true);
        RecordingService recording = Robolectric.buildService(RecordingService.class).get();
        Field live = RecordingService.class.getDeclaredField("live");
        live.setAccessible(true);
        live.set(null, recording);
        Field closed = RecordingService.class.getDeclaredField("closedShown");
        closed.setAccessible(true);
        closed.set(recording, true);
        assertTrue(RecordingService.closedNoticeShown());
        assertFalse(RecordingNotificationPlugin.isShown());
        closed.set(recording, false);
        assertTrue(RecordingNotificationPlugin.isShown());
    }

    private static Intent keepAlive(long maxClosedS) {
        return new Intent()
            .putExtra(HeartRateService.EXTRA_TITLE, "Tracker enregistre")
            .putExtra(HeartRateService.EXTRA_TEXT, "")
            .putExtra(HeartRateService.EXTRA_MAX_CLOSED_S, maxClosedS);
    }

    @Test
    public void laCeintureSeuleBalayeeSArreteSeuleAuBoutDuTemps() {
        HeartRateService service = started(60);
        service.onTaskRemoved(null);
        ShadowLooper.idleMainLooper(59, TimeUnit.SECONDS);
        assertFalse(shadowOf(service).isStoppedBySelf());
        ShadowLooper.idleMainLooper(2, TimeUnit.SECONDS);
        assertTrue(shadowOf(service).isStoppedBySelf());
    }

    @Test
    public void laPageQuiRevientRemetLaGardeAZero() {
        HeartRateService service = started(60);
        service.onTaskRemoved(null);
        ShadowLooper.idleMainLooper(50, TimeUnit.SECONDS);
        // La page revient et redemande le service : plus d'échéance.
        built.get(0).startCommand(0, 2);
        ShadowLooper.idleMainLooper(120, TimeUnit.SECONDS);
        assertFalse(shadowOf(service).isStoppedBySelf());
        // Balayée de nouveau : un compte neuf.
        service.onTaskRemoved(null);
        ShadowLooper.idleMainLooper(59, TimeUnit.SECONDS);
        assertFalse(shadowOf(service).isStoppedBySelf());
        ShadowLooper.idleMainLooper(2, TimeUnit.SECONDS);
        assertTrue(shadowOf(service).isStoppedBySelf());
    }

    @Test
    public void sansDureeDonneeAucuneGarde() {
        HeartRateService service = started(0);
        service.onTaskRemoved(null);
        ShadowLooper.idleMainLooper(24, TimeUnit.HOURS);
        assertFalse(shadowOf(service).isStoppedBySelf());
    }
}
