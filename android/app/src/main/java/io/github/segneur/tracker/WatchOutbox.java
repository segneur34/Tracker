package io.github.segneur.tracker;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * Les messages à envoyer à la montre, un à la fois : le SDK de Garmin ne suit qu'un envoi par application, l'état du
 * premier de deux envois simultanés est perdu ou mis au compte du second. Le suivant part au retour d'état, ou après
 * `LOST_MS` si le SDK n'en rend jamais : la file ne reste pas bloquée.
 *
 * Un message est une photo de l'état : un plus récent de même sorte (`key`) remplace celui qui attend, à sa place. Un
 * rang plus petit passe devant ceux qui attendent. Pour un seul fil d'exécution, le principal (WatchLink).
 */
final class WatchOutbox {

    /** Sans état rendu après ce délai, l'envoi est tenu pour perdu : d'ordinaire, il revient en 2 à 3 s. */
    static final long LOST_MS = 8000;

    /** Un envoi, qui fait son message au moment de partir ; il appelle `done` à son issue, réussie ou non. */
    interface Attempt {
        void send(Runnable done);
    }

    interface Delay {
        void after(long ms, Runnable task);
    }

    private static final class Waiting {
        final String key;
        final int rank;
        Attempt attempt;

        Waiting(String key, int rank, Attempt attempt) {
            this.key = key;
            this.rank = rank;
            this.attempt = attempt;
        }
    }

    private final Delay delay;
    /** Prévenu de la sorte d'un envoi dont le SDK n'a pas rendu l'état. */
    private final Consumer<String> onLost;
    private final List<Waiting> waiting = new ArrayList<>();
    private long lastId = 0;
    /** L'envoi en route, 0 sans aucun. */
    private long inFlight = 0;
    /** Vrai pendant qu'un envoi part : un état rendu avant la fin de l'appel ne fait pas partir le suivant dedans. */
    private boolean starting = false;

    WatchOutbox(Delay delay, Consumer<String> onLost) {
        this.delay = delay;
        this.onLost = onLost;
    }

    void add(String key, int rank, Attempt attempt) {
        for (Waiting old : waiting) {
            if (old.key.equals(key)) {
                old.attempt = attempt;
                return;
            }
        }
        int at = 0;
        while (at < waiting.size() && waiting.get(at).rank <= rank) at++;
        waiting.add(at, new Waiting(key, rank, attempt));
        next();
    }

    private void next() {
        if (starting) return;
        starting = true;
        while (inFlight == 0 && !waiting.isEmpty()) {
            Waiting first = waiting.remove(0);
            long id = ++lastId;
            inFlight = id;
            first.attempt.send(() -> release(id));
            if (inFlight != id) continue;
            delay.after(LOST_MS, () -> {
                if (inFlight == id) onLost.accept(first.key);
                release(id);
            });
        }
        starting = false;
    }

    /** L'état d'un envoi déjà tenu pour perdu, ou rendu deux fois, ne libère pas le suivant. */
    private void release(long id) {
        if (inFlight != id) return;
        inFlight = 0;
        next();
    }
}
