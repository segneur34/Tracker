package io.github.segneur.tracker;

import static org.junit.Assert.assertEquals;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

/** La file des envois vers la montre : un seul en route, son ordre, ses remplacements, un état jamais rendu. */
public class WatchLinkOutboxTest {

    private long nowMs = 0;
    private final List<Long> dues = new ArrayList<>();
    private final List<Runnable> tasks = new ArrayList<>();
    private final List<String> lost = new ArrayList<>();
    private final List<String> sent = new ArrayList<>();
    private final List<Runnable> states = new ArrayList<>();
    private final WatchOutbox outbox = new WatchOutbox((ms, task) -> {
        dues.add(nowMs + ms);
        tasks.add(task);
    }, lost::add);

    /** Un envoi dont le message dit l'heure où il part vraiment. */
    private void add(String key, int rank, String name) {
        outbox.add(key, rank, (done) -> {
            sent.add(name + "@" + nowMs);
            states.add(done);
        });
    }

    private void advanceTo(long ms) {
        for (int i = 0; i < dues.size(); i++) {
            if (dues.get(i) <= ms) {
                nowMs = dues.set(i, Long.MAX_VALUE);
                tasks.get(i).run();
            }
        }
        nowMs = ms;
    }

    private void state(int index) {
        states.get(index).run();
    }

    @Test
    public void unSeulEnRouteLHeureDevantFaiteAuDepart() {
        add("tm", 1, "timer");
        add("cfg", 2, "listes");
        add("ok", 1, "accusé");
        add("h", 0, "heure");
        assertEquals(Collections.singletonList("timer@0"), sent);
        nowMs = 2500;
        state(0);
        state(1);
        state(2);
        state(3);
        assertEquals(Arrays.asList("timer@0", "heure@2500", "accusé@2500", "listes@2500"), sent);
        // La file vide, le suivant part tout de suite.
        nowMs = 3000;
        add("tm", 1, "timer 2");
        assertEquals("timer 2@3000", sent.get(4));
    }

    @Test
    public void leplusRecentDeMemeSorteRemplaceCeluiQuiAttendASaPlace() {
        add("cfg", 2, "listes 1");
        add("cfg", 2, "listes 2");
        add("cfg autre montre", 2, "autre montre");
        add("cfg", 2, "listes 3");
        state(0);
        state(1);
        assertEquals(Arrays.asList("listes 1@0", "listes 3@0", "autre montre@0"), sent);
    }

    @Test
    public void unEtatJamaisRenduNeBloquePasEtArriveTardNeLiberePasLeSuivant() {
        add("cfg", 2, "listes");
        add("tm", 1, "timer");
        add("ok", 1, "accusé");
        advanceTo(WatchOutbox.LOST_MS - 1);
        assertEquals(1, sent.size());
        advanceTo(WatchOutbox.LOST_MS);
        assertEquals(Arrays.asList("listes@0", "timer@" + WatchOutbox.LOST_MS), sent);
        assertEquals(Collections.singletonList("cfg"), lost);
        // L'état des listes arrive enfin : le timer est toujours en route, rien d'autre ne part.
        state(0);
        assertEquals(2, sent.size());
        state(1);
        assertEquals(3, sent.size());
        // Rendu deux fois : sans effet, et l'échéance d'un envoi déjà rendu ne dit rien.
        state(1);
        advanceTo(10 * WatchOutbox.LOST_MS);
        assertEquals(Arrays.asList("cfg", "ok"), lost);
    }

    @Test
    public void unEchecImmediatFaitPartirLeSuivantUneFoisLAppelFini() {
        List<String> order = new ArrayList<>();
        outbox.add("tm", 1, (done) -> {
            outbox.add("cfg", 2, (next) -> order.add("listes"));
            done.run();
            order.add("timer");
        });
        assertEquals(Arrays.asList("timer", "listes"), order);
    }
}
