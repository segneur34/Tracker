# Limites et failles

## Mémoire par montre

Relevé le 04/12/2026 dans `%APPDATA%\Garmin\ConnectIQ\Devices\<modèle>\compiler.json` (SDK du poste, qui fait foi ; les forums donnent des chiffres contradictoires).

| Montre | Application (watchApp) | Arrière-plan | API |
|---|---|---|---|
| Instinct 2, 2X | 96 Ko | 32 Ko | 3.4 |
| Instinct 3 Solar 45 mm | 128 Ko | 32 Ko | 6.0 |
| **Instinct 3 AMOLED 45 et 50 mm** (montre de l'utilisateur : 45 mm) | **768 Ko** | 64 Ko | 6.0 |
| fēnix 7, Forerunner 965, Forerunner 265, Forerunner 165 | 768 Ko | 64 Ko | 5.2 |
| fēnix 8 (47 et 51 mm), vívoactive 6 | 768 Ko | 64 Ko | 6.0 |
| Forerunner 255 | 512 Ko | 64 Ko | 5.2 |
| Edge 840 (compteur vélo) | 1 Mo | 32 Ko | 6.0 |

- **Tout le code est chargé en mémoire** (les ressources non) ; il n'y a aucun chargement de code à la demande. Une famille que la montre ne peut pas porter s'écarte à la compilation, par produit.
- Application actuelle : 63 Ko de programme sur l'Instinct 3 AMOLED, environ 42 Ko employés en session sur 763 : de quoi ajouter les quatre autres familles plusieurs fois.
- **Petites montres abandonnées le 04/12** (Instinct 2, Instinct 3 Solar) : elles n'auraient pas porté les cinq familles (25 à 28 Ko de marge sur l'Instinct 2, 15 à 30 Ko de plus estimés). Toutes les montres visées ont l'API 5.2 au moins : sous-sports récents (gravel, HIIT…) disponibles.
- Un champ de données (piste des profils natifs, LIAISON.md) a moins de place : 128 Ko sur l'Instinct 3 AMOLED et la fēnix 8, 256 Ko sur la fēnix 7 et la Forerunner 965 ; son arrière-plan 64 Ko.

## Failles et risques, du plus grave au moins grave

| # | Gravité | Faille | Parade |
|---|---|---|---|
| 1 | haute | Toute liaison passe par Garmin Connect, qui a déjà cassé ces usages (4.20, 4.40, 4.57, 5.8, CIQQA-4631) | deux transports + le câble ; rien de vital sur une seule voie |
| 2 | haute | Essais de liaison sur un seul couple montre-téléphone, courts, avec des points simulés | essais longs avant de bâtir (LIAISON.md, dernière section) |
| 3 | haute | L'application du téléphone doit être en vie pour recevoir ; Android 12+ interdit de lancer le service depuis l'arrière-plan ; le Xiaomi a figé une fois | la montre garde et réessaie ; « session prête » par message ; conseil de réglage de batterie |
| 4 | haute | La montre ne relit pas son FIT : pour envoyer par la liaison, il faut une seconde copie de la trace sur la montre | copie compacte à 1 Hz, capacité de stockage à mesurer d'abord |
| 5 | haute | Course et vélo enregistrés par les profils natifs de Garmin (gardés, réponse du 04/12) ne remontent par aucune liaison | import automatique par le PC à la recharge ; essai d'un champ de données Tracker dans le profil natif |
| 6 | moyenne | Enregistrement « intelligent » (1 à 9 s entre points) : pointes écrêtées, moins de manœuvres lues (41 contre 65 le 27/11) | régler « chaque seconde » sur la montre ; la copie à 1 Hz y échappe |
| 7 | moyenne | La diffusion de FC de la montre se coupe quand notre application s'ouvre | FC envoyée en direct par Garmin Connect (lot 348, LIAISON.md §4) ; à défaut, par le fichier, au passage par le PC |
| 8 | moyenne | Le serveur local du téléphone n'a aucune authentification : une autre application peut écrire une fausse session ou lire les balises | jeton donné à la montre par message, tailles bornées, validation stricte |
| 9 | moyenne | Envois partiels, doublons (avec le même FIT importé par câble, ou une session du téléphone au même moment) | identifiant de session, morceaux numérotés, accusé, dédoublonnage |
| 10 | moyenne | Activités en dur sur la montre contre activités créées par l'utilisateur dans Tracker ; activité supprimée ou cachée | table de secours sur la montre, liste reçue du téléphone, codes stables |
| 11 | moyenne | vívoactive 6 : deux boutons et tactile ; la navigation de Gtracker (haut, bas, menu, toucher ignoré) n'y marche probablement pas, jamais vu | ne pas la viser, ou une navigation propre |
| 12 | moyenne | Huit produits à vérifier à chaque lot (compilation, captures sur cinq modèles) : lots très lourds en temps et en jetons | 2 ou 3 produits pour Tracker ; une commande « tout construire » |
| 13 | moyenne | Chien de garde (« Watchdog Tripped ») : un calcul long coupe l'application, tôt sur les petites montres | calculs découpés sur minuteur (pente lissée, vent calculé, sauts à 25 Hz) |
| 14 | moyenne | Taille au-delà de 64 Ko inconnue ; lenteurs passagères (6,5 s pour 1 Ko sans Internet) | morceaux de 16 à 32 Ko, délais larges, reprises |
| 15 | moyenne | Licence du SDK compagnon « personnelle », non cessible ; compte et clé Garmin non transférables | sans effet pour Tracker (usage personnel) ; à régler avant toute vente |
| 16 | faible | Sans `kotlin-stdlib`, plantage à la réception d'un message | dépendance déclarée, essai de construction qui la vérifie |
| 17 | faible | Port fixe 8765 pris par une autre application | port de repli annoncé par message |
| 18 | faible | Lecture MTP sous Windows par `Shell.Application` asynchrone et fragile | surveillance de la copie ; plus tard un petit programme sur l'API WPD |
| 19 | faible | Publication sur le magasin Connect IQ : revue de plusieurs semaines fin 2026 | sans objet tant que l'application s'installe par câble (`GARMIN\APPS`) |
| 20 | faible | Pas d'iPhone ; Garmin Connect doit être installé et la montre appairée | hors périmètre |

## Questions de fond (franchise)

- **Valeur ajoutée à pied et à vélo** : les profils natifs de Garmin font déjà très bien la course et le vélo, et Tracker importe leurs FIT. Refaire ces familles sur la montre n'a de sens que pour ce qui est propre à Tracker : ses activités, ses chiffres du direct, le fractionné selon ses séances, l'envoi automatique au téléphone. C'est ce qui justifie le menu complet demandé ; à garder en tête pour ne pas réécrire ce que Garmin fait mieux (carte, guidage, entraînements natifs).
- **Pas de calcul partagé** : tout calcul de Tracker voulu en direct sur la montre se réécrit en Monkey C, aux mêmes seuils ; deux codes à tenir d'accord (Gtracker l'a fait pour les bords : `Bords.mc` porte `liveLegs.ts`). Les analyses restent dans Tracker : la montre ne montre que le direct.
