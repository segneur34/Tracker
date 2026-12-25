package io.github.segneur.tracker;

import java.util.Map;

/**
 * Fréquence cardiaque envoyée par l'application Tracker de la montre (montre/source/commun/EnvoiFc.mc) : lecture d'un
 * message, sans Android ni SDK de Garmin, pour être testée. Le message vient d'une autre application (Garmin Connect) :
 * tout ce qui n'a pas la forme attendue est ignoré.
 */
final class WatchHeartMessage {

    /** Retard en dessous duquel une mesure vaut pour l'instant de sa réception, en millisecondes. */
    static final long FRESH_MS = 5000;
    /** Écart d'horloge au-delà duquel la date de la montre n'est pas crue, en millisecondes. */
    static final long CLOCK_TRUST_MS = 10 * 60_000;
    private static final int MAX_BPM = 255;

    final int bpm;
    /** Instant retenu, à l'horloge du téléphone. */
    final long timeMs;

    private WatchHeartMessage(int bpm, long timeMs) {
        this.bpm = bpm;
        this.timeMs = timeMs;
    }

    /** La mesure portée par `content`, reçue à `nowMs` ; `null` si ce n'en est pas une. */
    static WatchHeartMessage read(Object content, long nowMs) {
        if (!(content instanceof Map)) return null;
        Map<?, ?> map = (Map<?, ?>) content;
        if (!"fc".equals(map.get("t"))) return null;
        Object bpm = map.get("b");
        Object seconds = map.get("s");
        if (!(bpm instanceof Number) || !(seconds instanceof Number)) return null;
        int value = ((Number) bpm).intValue();
        if (value <= 0 || value > MAX_BPM) return null;
        return new WatchHeartMessage(value, timeOf(((Number) seconds).longValue() * 1000, nowMs));
    }

    /**
     * Le trajet par Garmin Connect prend une seconde, et l'enregistreur refuse une mesure de plus de 3 s : une mesure
     * récente est datée de sa réception, comme celle d'une ceinture. Une mesure restée en file (téléphone hors de
     * portée, application figée) garde sa vraie date, et l'enregistreur l'écarte. Horloges en désaccord franc : la
     * réception.
     */
    private static long timeOf(long watchMs, long nowMs) {
        long lateMs = nowMs - watchMs;
        return lateMs > FRESH_MS && lateMs < CLOCK_TRUST_MS ? watchMs : nowMs;
    }
}
