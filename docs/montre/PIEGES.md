# Pièges connus (tirés du travail de Gtracker, 24 au 27/11/2026)

Une ligne chacun. Le détail est dans `D:\gong tracker\Gtracker\montre\LISEZMOI.md`.

## Monkey C et compilation

- Sans `base.sourcePath`, le compilateur lit tous les `.mc` du projet.
- `(:debug)` est écarté d'une construction `-r` (release), `(:release)` des autres : une fonction de mise au point a sa jumelle vide.
- Un second jungle **remplace** une propriété du premier au lieu de s'y ajouter.
- `<famille>.excludeAnnotations` remplace celle de `base` (scénarios compris) : préférer des dossiers de sources par variante.
- Une constante de module élimine la branche morte d'un `if`, d'un `?:` ou d'un `&&` ; un champ, un paramètre ou une lecture de la montre, non.
- Le compilateur n'élimine pas une fonction inutilisée : la mettre dans le dossier de sa variante.
- Un symbole nommé dans une branche morte doit exister quand même : jumelle de même signature.
- Une ressource absente d'une famille d'écran casse sa compilation si un fichier compilé pour elle la nomme.
- Un dossier de langue garde ses textes sous cette langue : un texte propre à une famille d'écran va dans trois dossiers (`-fam`, `-fam-eng`, `-fam-spa`).
- Un produit d'une taille sans dossier de polices ne compile plus : ajouter la taille à `TAILLES` de `polices.mjs`.
- Une constante de sport ou de sous-sport absente du niveau d'API fait échouer la compilation, une valeur inconnue d'un modèle peut le planter : `Activity has :SUB_SPORT_…`.
- Le chien de garde (« Watchdog Tripped ») coupe tôt sur l'Instinct 2 : découper les longs calculs sur un minuteur (la démonstration envoie ses positions par 10).
- Toute fonction `(:test)` est jouée comme un essai : les aides vont en `static` d'une classe `(:test)`.
- Un essai ne doit jamais appeler `System.exit` (d'où `quitterALaFin`).
- Un `new Enregistreur()` dans un essai lit l'activité gardée par le simulateur : la poser dans l'essai.
- `Location.toRadians()` rend des nombres de 64 bits : ne pas passer en 32 bits avant de soustraire deux positions proches (40 cm d'erreur).
- Un `Float` de 32 bits ne distingue plus deux dates en secondes depuis 1970 à moins de 128 s : compter depuis une origine proche.
- `setAntiAlias` manque sur l'Instinct 2 et l'Instinct 3 Solar : garder son test `has`.
- Une vue remplacée par `switchToView` ne revient pas au bouton retour.
- Instinct 2S : `getWidth()` rend 163.

## Fichier FIT

- FitContributor demande sa propre permission dans le manifeste.
- Un champ ajouté doit rester tenu par une variable de l'objet, sinon il n'est pas écrit, sans erreur.
- Pas de texte dans les points ; un nombre plutôt qu'un texte partout.
- Au plus 256 octets par message, environ 16 champs développeur par activité.
- Un champ se vérifie dans le fichier écrit, pas au seul code.
- La montre écrit environ un message 160 (`gps_metadata`) par seconde, que ni Tracker ni Gtracker ne lisent.

## Écran et boutons

- `FONT_NUMBER_*` n'a ni virgule ni lettres, et ses chiffres sont petits : d'où les polices maison (Inter compressé en largeur à 0,8 et 0,85, permis par sa licence).
- Un dessin n'a qu'une couleur : un logo existe en deux fichiers (noir et blanc).
- Les hauteurs des polices du système n'ont rien de commun d'un modèle à l'autre : vérifier sur les deux sortes d'écran.
- Le tour du sous-écran des Instinct déborde son cadre d'environ 14 px ; le coin coupé du bas droit suit une diagonale.
- `Menu2` ne montre que deux lignes : ouvrir le menu sur la ligne à capturer.
- Rendre faux sur `KEY_ESC` laisse la montre fermer l'application ; les gestes du toucher rendent vrai pour être ignorés.
- Le bas gauche tenu est pris par la montre.
- On ne peut pas mettre l'application dans les raccourcis de boutons : la mettre en favori.
- Une application ouverte depuis un aperçu est fermée après un moment d'inactivité.
- Une unité longue (« km/h ») à droite des grands chiffres sort du cadran : `dessinerCentre` réduit sa police. Seule une capture le montre.

## Outil, simulateur, poste

- Le code de sortie de `monkeydo` vaut 1 même quand tout va bien : juger sur la sortie.
- Le simulateur met quelques secondes à répondre, exige une session Windows ouverte ; un port pris par un autre programme bloque `monkeydo`.
- Changer de modèle demande environ 5 s avant une capture ; une capture a déjà montré l'écran de la construction précédente (`--secondes 8` et un regard sur l'image).
- Sans positions ni mouvements simulés, une session n'y écrit qu'un point : un champ des points se voit déclaré, pas rempli.
- Un écran vide se juge à l'écart à la couleur dominante (le cadran du modèle transparaît).
- Le simulateur se met parfois à n'écrire que des `.fit` de 107 octets : le quitter puis le relancer.
- Une session laissée ouverte par `capture` finit dans le fichier suivant : simulateur frais avant de relire un champ.
- La construction de mise au point embarque les chemins des sources : comparer les mémoires sous des chemins de même longueur.
- Un `.bat` se lance par cmd, chaque chemin entre guillemets.
- PowerShell confond `$fenetre` et `-Fenetre` (pas de casse).
- Construire depuis une copie propre du commit quand un agent travaille dans l'arbre.
- Un logo tiré de `activityArt.tsx` ne finit pas toujours par `z` : le remplissage ferme le tracé.

## Montre branchée (MTP)

- La montre apparaît dans « Ce PC », sans lettre de lecteur.
- **Débrancher et rebrancher entre deux `installer`**, sinon la seconde copie ne remplace pas la première.
- Le `.prg` disparaît de `APPS` après rebranchement : c'est normal.
- En MTP, `Name` n'a pas d'extension : le vrai nom est `System.FileName`, la date `System.DateModified` (UTC), la taille `System.Size`.
- Refus « -400 » : copier sous un autre nom (sans changer l'identifiant d'une application publiée). « Signature check failed » : programme compilé pour un autre modèle.
- Journal : créer `GARMIN\APPS\LOGS\<NOM>.TXT` ; plantages dans `CIQ_LOG.YAML` (ou `.YML`).
- Réglage de la montre « Enregistrement des données » : le mettre à « chaque seconde ».

## Liaison et Android

- Le SDK compagnon 2.4.0 exige `kotlin-stdlib`, qu'il ne déclare pas.
- Le mode « service lié » de la 2.4.0 ne livre rien.
- Le SDK est unique dans le processus : une seconde `initialize` (activité recréée) n'est jamais annoncée prête et coupe les messages ; une seule `WatchLink` partagée (lot 348).
- Xiaomi : un `adb install` doit être accepté en 10 s, écran déverrouillé.
- Forums : `SensorLogging` est défectueux ; fēnix 8 et Enduro 3 perdent le GPS dans les applications ; pause automatique imposée sur fēnix 8 et FR570.

## Méthode

- Un agent par point, trois fichiers au plus, captures de référence prises en une seule commande.
- Une généralisation du code existant se coupe en deux lots : le mécanisme, puis l'écran (des agents ont dépassé 200 000 à 600 000 jetons).
- Juridique : ni nom ni logo de Garmin sans accord ; aucun code de Pumpfoil (licence AGPL).
