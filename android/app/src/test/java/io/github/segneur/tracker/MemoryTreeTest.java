package io.github.segneur.tracker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import io.github.segneur.tracker.MemoryTree.Fate;
import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/**
 * L'arbre du dossier mémoire : un `base` qui sortirait de l'arbre est refusé par `MemoryTree.baseDir` avant toute
 * requête (ni arbre ni fournisseur ne sont touchés : les deux sont `null` ici), un dossier que le fournisseur ne donne
 * pas est une erreur, et ce que la lecture d'un dossier fait de chaque enfant (`fate`), provisoires en cours
 * d'écriture épargnés.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class MemoryTreeTest {

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    @Test
    public void sousDossierHorsDeLArbreRefuseSansRienLire() {
        MemoryTree memory = new MemoryTree(null);
        for (String no : new String[] { "..", "../Documents", "Tracker/..", "/Tracker", "Tracker/", "a//b", "C:\\Tracker", "content://autre/arbre" }) {
            assertNull(no, memory.baseDir(null, no));
        }
    }

    @Test
    public void unCurseurNulLeveUnDossierVideRendUneListeVide() throws Exception {
        FakeDocuments documents = FakeDocuments.install(folder.newFolder("memoire"));
        MemoryTree memory = new MemoryTree(RuntimeEnvironment.getApplication().getContentResolver());
        assertTrue(memory.children(FakeDocuments.tree(), FakeDocuments.ROOT_ID).isEmpty());
        documents.unreadable = "";
        try {
            memory.children(FakeDocuments.tree(), FakeDocuments.ROOT_ID);
        } catch (IOException e) {
            assertEquals("ni absent ni refusé : la page et le PC le disent illisible", "UNKNOWN", MemoryTree.errorCode(e));
            return;
        }
        fail("un dossier illisible passe pour vide");
    }

    private static Set<String> names(String... names) {
        return new HashSet<>(Arrays.asList(names));
    }

    @Test
    public void echangesInterrompusTerminesALaLecture() {
        Set<String> withOriginal = names("a.gpx", "a.gpx.tracker-tmp", "b.gpx.tracker-tmp", "c.gpx.tracker-new");
        assertEquals(Fate.SHOW, MemoryTree.fate("a.gpx", false, withOriginal, false));
        assertEquals("original intact à côté", Fate.DELETE_TEMP, MemoryTree.fate("a.gpx.tracker-tmp", false, withOriginal, false));
        assertEquals("original déjà retiré", Fate.RESTORE_TEMP, MemoryTree.fate("b.gpx.tracker-tmp", false, withOriginal, false));
        assertEquals(Fate.DELETE_NEW, MemoryTree.fate("c.gpx.tracker-new", false, withOriginal, false));
        // Un dossier, le suffixe seul, ou une autre casse, sont montrés tels quels.
        assertEquals(Fate.SHOW, MemoryTree.fate("x.tracker-tmp", true, withOriginal, false));
        assertEquals(Fate.SHOW, MemoryTree.fate(".tracker-new", false, withOriginal, false));
        assertEquals(Fate.SHOW, MemoryTree.fate("a.gpx.TRACKER-TMP", false, withOriginal, false));
        assertEquals("b.gpx", MemoryTree.originalOf("b.gpx.tracker-tmp"));
    }

    @Test
    public void provisoireEnCoursDEcritureEpargne() {
        Set<String> withOriginal = names("a.gpx", "a.gpx.tracker-tmp", "b.gpx.tracker-tmp", "c.gpx.tracker-new");
        assertEquals("création en cours : cachée, pas effacée", Fate.HIDE, MemoryTree.fate("c.gpx.tracker-new", false, withOriginal, true));
        assertEquals("remplacement en cours : caché, pas effacé", Fate.HIDE, MemoryTree.fate("a.gpx.tracker-tmp", false, withOriginal, true));
        assertEquals("original retiré à l'instant : montré sous son nom, pas renommé", Fate.SHOW_AS_ORIGINAL, MemoryTree.fate("b.gpx.tracker-tmp", false, withOriginal, true));
    }

    @Test
    public void nomsEnCoursDEcriture() {
        String name = "écrit-en-cours.gpx.tracker-new";
        assertFalse(MemoryTree.writing(name));
        MemoryTree.startWriting(name);
        assertTrue(MemoryTree.writing(name));
        assertFalse(MemoryTree.writing("autre.gpx.tracker-new"));
        MemoryTree.stopWriting(name);
        assertFalse(MemoryTree.writing(name));
        // Une fin de trop ne compte pas en négatif.
        MemoryTree.stopWriting(name);
        assertFalse(MemoryTree.writing(name));
    }

    @Test
    public void deuxEcrituresDuMemeNomNeSeLiberentPasLUneLAutre() {
        String name = "même-nom.json.tracker-tmp";
        // La page écrit : la liaison est refusée sous ce nom, sans rien noter.
        MemoryTree.startWriting(name);
        assertFalse(MemoryTree.tryStartWriting(name));
        MemoryTree.startWriting(name);
        MemoryTree.stopWriting(name);
        assertTrue("une écriture reste en cours", MemoryTree.writing(name));
        MemoryTree.stopWriting(name);
        assertFalse(MemoryTree.writing(name));
        // La liaison tient le nom : une page qui écrit le même s'ajoute au compte.
        assertTrue(MemoryTree.tryStartWriting(name));
        MemoryTree.startWriting(name);
        MemoryTree.stopWriting(name);
        assertTrue(MemoryTree.writing(name));
        MemoryTree.stopWriting(name);
        assertFalse(MemoryTree.writing(name));
    }

    @Test
    public void suffixesCommeCeuxDuProtocole() {
        assertEquals(ComputerLinkProtocol.TEMP_SUFFIX, MemoryTree.TEMP_SUFFIX);
        assertEquals(ComputerLinkProtocol.NEW_SUFFIX, MemoryTree.NEW_SUFFIX);
    }
}
