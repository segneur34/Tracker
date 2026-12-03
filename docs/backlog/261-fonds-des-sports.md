# 261 · Fonds de page des autres sports, à la hauteur de celui de la voile

Noté le 29/11, redemandé le 02/12 : « améliorer les fonds autres que celui de bateau, qui est très bien ». Opus/high. Planche d'images d'abord ; aucun code de l'application avant le choix de l'utilisateur.

## Aujourd'hui

- **Voile** : le champ de traînées (lots 243 et 262, HISTORIQUE points 342 et 352).
  - Quatre images WebP (`src/assets/champ/`, clair et sombre, entière et portrait), posées par `components/PageField.tsx` et `PageField.css` en couche fixe derrière la page.
  - Rien en mode Économe ; cartes et panneaux opaques par-dessus.
  - Images refaites depuis deux SVG par `outils/champ/rendre.mjs`, avec le Chrome sans fenêtre du banc.
  - L'utilisateur le trouve très bien : c'est le modèle.
- **Autres familles** : un motif fin en tuile répétée (`components/PageBackdrop.tsx`, dessins dans `core/backdropPattern.ts`, encre dans `ui.css`, `.page-backdrop--<famille>`) : à pied, sentier et courbes de niveau ; vélo, courbes de dénivelé ; surf, vague ; fractionné, traits de vitesse ; sans session, courbes de niveau. Le Profil, Sport, Réglages, Statistiques et les tutoriels prennent le fond de la famille préférée (`useFavoriteBackdrop`).

## Voulu

- Pour à pied, vélo, surf et fractionné (et le fond « sans session »), un fond de la même qualité que le champ de la voile : un vrai dessin plein écran, dans l'esprit du sport, discret derrière des cartes blanches. Pistes :
  - à pied : relief, sentiers et courbes de niveau en traits fluides ;
  - vélo : routes en lacets, lignes de vitesse, dénivelé ;
  - surf : houle, lignes de vagues qui déroulent ;
  - fractionné : battements, pulsations, rythmes ;
  - ajouter ses propres idées.
- Même mécanique que la voile : une source SVG par fond et par thème, les WebP faits par un `rendre.mjs` généralisé (`outils/champ/`), posés par `PageField` (rendu par famille). Image portrait au téléphone droit, rien en Économe, poids raisonnable (mesurer : la voile ajoute 1,3 Mo, une seule image chargée à la fois).
- Lisibilité : opacité et voile de lisibilité comme la voile ; cartes et panneaux opaques ; liseré à la couleur du sport inchangé.

## Étapes

1. **Planche** (copie de travail jetable sous `.claude/worktrees/`, rien dans le dépôt principal) :
   - deux ou trois propositions par famille, en captures 390 × 844 de leur bibliothèque et du Profil, de jour et de nuit ;
   - une vue ordinateur 1440 × 900 pour celle que Claude recommande ;
   - la voile à côté, pour comparer ;
   - planche en images, montrée à l'utilisateur, qui choisit.
2. **Code** du choix : fonds en WebP, `PageField` par famille, `PageBackdrop` ne garde son motif tuilé que pour ce qui n'a pas de fond ; tests du rendu (`rendre.test.mjs`) ; banc `familles`, `profil`, `tailles`, et les bibliothèques.

## Avancement

**02/12, à pied, premier tour de planche (Opus)**, en pause faute de jetons, à reprendre dans la même discussion.
- Demande de l'utilisateur : partir de son extrait de carte IGN (Forêt domaniale de l'Espinouse, Col du Poirier, Rocs du Baus), le simplifier (ni légende, ni domaines verts, ni limites violettes, ni noms, moins de traits) pour un fond plus beau que le motif tuilé actuel, à la densité du champ de la voile, dans un esprit course et rando. Si l'équilibre est bon, une version vélo plus douce suivra.
- Méthode retenue : relief reconstruit d'après l'extrait (points cotés, ruisseaux, environ 600 ravines tracées par la plus grande pente), puis courbes de niveau tous les 20 m (maîtresses tous les 100 m), dans le cadre 1280 × 1024 de la voile. Gommer l'image aurait laissé des trous aux noms.
- Six styles sur ce relief, en clair et en sombre : 1 carte épurée (courbes brun-roux, ruisseaux, sentier rouge pointillé), 2 tirets d'altitude (ocre vers pourpre, cousin de la voile), 3 estompe (ombrage doux, courbes de 50 m), 4 gravure (hachures de pente), 5 traces de sortie (courbes pâles, sorties aux couleurs de vitesse), 6 strates (aplats sable par 50 m).
- Recommandation de Claude : la 1 (la plus rando, discrète, facile à adoucir pour le vélo) ; la 2 pour l'air de famille avec la voile ; un mélange 1 et 3 est possible. Réponse de l'utilisateur : « bon départ », pas encore de choix.
- Tout est dans `.claude/worktrees/fonds-course/` (hors dépôt) : `relief.mjs` (relief et courbes), `styles.mjs` (les six SVG dans `styles/`, relief en cache dans `relief.json`), `planche.html` (`?all=voile,epuree,…&th=clair` ou `?s=<style>`, capture par Chrome sans fenêtre), planches `vue-clair.png`, `vue-sombre.png`, `detail-<style>.png`, extrait d'origine `extrait-carte.png`.
- **03/12, second tour** : l'utilisateur retient la 2, avec un dégradé de couleurs plus large. Six variantes (`tirets.mjs`, `styles/t-*.svg`, planches `vue2-clair.png` et `vue2-sombre.png`), toutes avec les couleurs réparties selon la longueur de courbes de chaque altitude, pour que toute la palette se voie : 2a spectre (palette de vitesse de l'application, bleu → violet), 2b teintes de carte (vert → violet), 2c crépuscule (bleu nuit → or), 2d rouge de la famille à pied (clair → bordeaux), 2e spectre avec courbes maîtresses épaisses tous les 100 m, 2f couleur selon la pente (plat bleu, raide rouge). Choix attendu.
- **03/12, choix : 2a, spectre** (`styles/t-spectre-<thème>.svg`, 372 Ko chacun, comme ceux de la voile). Plan d'installation, à l'identique de la voile, **fait le 03/12** (sauf le retrait du motif tuilé `course`, gardé pour les tests de son dessin comme celui de la voile) :
  1. Sources dans le dépôt : les deux SVG en `outils/champ/apied-clair.svg` et `apied-sombre.svg`, et leur générateur (`relief.mjs`, `tirets.mjs`, sans dépendance) en `outils/champ/apied/` pour pouvoir les refaire (celui de la voile manque : ne pas refaire l'erreur).
  2. `rendre.mjs` généralisé : une liste des fonds (`champ` pour la voile, `apied`), option `--fond <nom>` (tous par défaut), images `src/assets/champ/<fond>-<thème>[-portrait].webp` ; noms de la voile inchangés, ses images non refaites. Mesurer le poids (`--mesure`), environ 1,3 Mo de plus, une seule image chargée à la fois.
  3. `PageField` prend la famille (`page-field--voile`, `page-field--course`) ; `PageField.css` donne les quatre images de chaque famille, même requête portrait 3/4, même opacité `--field-opacity`, rien en Économe. Voir à l'écran si le spectre de jour demande une opacité propre (sur la planche à 0,62, il reste lisible).
  4. Qui le pose : `PageBackdrop` rend `PageField` pour `voile` et `course` (Profil, accueil, Statistiques, Réglages, tutoriels suivent, par le sport préféré) ; `AnalysisShell` (`field = family === 'voile'`) et `SessionLibrary` (`has-field`) passent à un ensemble de familles à champ, pour le fond et le voile de lisibilité. Le motif tuilé `course` de `core/backdropPattern.ts` n'a plus d'usage : le retirer.
  5. Tests : `rendre.test.mjs` vérifie les images de chaque fond ; banc `familles`, `profil`, `tailles` et la bibliothèque à pied, de jour et de nuit.
- Suite : choix de l'utilisateur, second tour sur une ou deux propositions, puis version vélo ; ensuite seulement les WebP (`outils/champ/rendre.mjs` généralisé) et le code (étape 2).

## Décisions à suivre

CLAUDE.md (DA de la maquette Canva, une couleur par famille, variables de `theme/tokens.css`) ; DECISIONS §11 (« Accueil et fonds de page ») et HISTORIQUE points 342 et 352. Ne pas toucher au fond de la voile.
