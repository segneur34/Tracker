# 315 · Ménage : doublons, code mort et optimisations faciles

Brief : section L8 de `docs/backlog/307-relecture-decembre.md`. Constats détaillés, preuves `fichier:ligne` (lignes de `929d836`, à revérifier dans le code du jour) dans `C:\Users\segne\.claude\plans\relecture-1512\` : `angle-D.md` (D-3, D-5, D-9, D-11, D-12, D-13, D-14, D-15), `angle-A.md` (A-3, A-4, A-5, A-6), `angle-M.md` (M-4), `angle-B.md` (B-6), `angle-O.md` (O-3, O-4). Lot neutre au banc (texte identique, programme Windows compris), sauf le refus d'un sous-dossier choisi comme mémoire (une phrase).

Coupé en deux le 22/12, codés en parallèle dans deux copies, commités l'un après l'autre (« Lot 315 A », « Lot 315 B ») :

## 315 A · doublons et code mort (Sonnet/high)

Dans l'ordre :
1. `core/folderNames.ts` : sous-dossiers et suffixes de la mémoire en un seul endroit (A-5, D-3, M-4) ; `reglages`, `corbeille` et `synchro` refusés comme dossier mémoire (une phrase claire à l'utilisateur, dans le style des refus existants) ; `nativeConstants.test.ts` compare aussi `remoteTemps.ts`.
2. `core/normTables.ts` : tables de FC de repos et de VO2max lues d'une seule façon (D-5).
3. Formateurs de dates et d'heures pris de `calendar.ts` (D-12).
4. `planeProjection` réemployé là où le plan local est recalculé (D-13).
5. `unescapeXml` dans `core/xml.ts`, une seule copie (D-14).
6. Petites aides recopiées restantes de D-15 (le `formatMeters` du direct est déjà fait au lot 313).
7. Restes de « Récupérer » (`phoneCable.ts`, A-3) et exports morts ou appelés seulement par les tests (A-4) ; les tests des enveloppes portent sur la fonction que l'application appelle.
8. `createListeners` déplacé dans `core/`, repris par les modules de `platform/` (huit copies) en mode sûr : un abonné qui lève une erreur ne coupe pas les autres et l'erreur est montrée (A-6).
9. Membres du pont du programme Windows rendus obligatoires (plus de compatibilité avec une « coquille plus ancienne », B-6) et gabarit commun des ponts et des abonnements natifs (D-9).
10. Test de parité des sons TypeScript et Java (D-11 ; la veille GPS part au lot 316).

Hors de 315 A : l'écriture différée commune (D-6) attend le lot 272 (à faire juste après lui, jamais en parallèle) ; rien de l'enregistreur au-delà du nécessaire (`useRecorder.ts` sera découpé au 316).

## 315 B · optimisations (Sonnet/high)

1. O-3 : `resummarize` (`src/hooks/sessionLibrary/recordWrites.ts`) et `summarizeGpxText` passent par le worker (`runInWorker('summarize', text, summarizeGpxOptions(…))`, comme la file des résumés ; mêmes chiffres, `summarizeGpx` étant la forme pure d'`analyzeGpx`) ; `summarizeGpxText` devient asynchrone, son appelant suit. Test : mêmes résumés qu'avant.
2. O-4 : repère `launchMark('script')` en tête de `src/main.tsx` (pièce du 272a, lu avec sa mesure au téléphone).
3. O-4 : React Router en version de production (`resolve.alias` dans `vite.config.ts`, chemin interne du paquet commenté : à revoir à chaque mise à jour).
4. Images de démarrage Android en WebP (≈ 2 à 3 Mo d'APK en moins), si un outil de conversion est disponible sur le poste ; sinon le dire, sans installer d'outil.

Hors de 315 B : repli en ligne du worker et synchronisation chargés à la demande, seulement si la mesure du 272a le justifie (après la mesure au téléphone).

## Vérification

`npm run verif` après chaque partie ; banc identique avant et après : `general`, `onglets`, `imports`, `library`, `reglages`, `allure-session`, `brouillon-voile`, `fc-repos`, `test-vo2`, et le programme Windows (`exe-tous.mjs`) pour 315 A ; `general`, `allure-session`, `brouillon-voile`, `altitude` pour 315 B. Tests Android si `android/` change.
