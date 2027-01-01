# GoëloRides • Recette de janvier 2027

Base 5bf8f00. Périmètre fourni dans la demande, rapport du 29 décembre non retrouvé. Aucun déploiement. Conserver les constats de sécurité détaillés hors du site statique.

## Critères et résultats

- GPX local réussi. La référence sans dossier GoeloRides#13-20KM.gpx devient gpx/GoeloRides%2313-20KM.gpx. Le fichier manquait dans Git. Le téléchargement de secours à partir des points embarqués ne réparait pas cette URL. Copie conforme de l’objet public rides-gpx suffixé GoeloRides_13-20KM.gpx, 419 couples latitude/longitude identiques dans le même ordre à front_config.embeddedPoints, écart maximal nul. Le nom Strava interne mentionne #8. Aucun renommage ni modification du XML.
- Fiche du 20 avril 2027 à 09 h. Groupe Blanc, level-blanc, 18–22 km/h, 16,8 km et 200 m D+ concordent avec Découverte dans js/goelo-levels.js. Le champ niveau est vide. Le panneau « Mon niveau » affiche Découverte pour le groupe et ne précise aucun niveau individuel requis. Test sur données reproduites après lecture Supabase. Seul l’organisateur peut confirmer une éventuelle exigence supplémentaire.
- python tests/participation-modal.py avec Playwright et Chromium. Tests invités réussis aux largeurs 320, 390, 768 et 1440. À 390 px, contrôleur parcours.js sur HTML local avec scripts sélectionnés et données simulées, vérification du titre, téléchargement, empreinte SHA-256 et XML, pseudo seul, confirmation puis annulation. Aucun appel de participation réel. Carte et services externes hors test.
- python tests/participation-modal.py --webkit avec Playwright WebKit 26.5 sous Linux, profil iPhone 13, 390 × 664 px. Test tactile simulé sur la fiche #17 avec réponses Supabase fictives. Titre, téléchargement avec extension .gpx, empreinte identique à l’original, 419 points, pseudo seul, confirmation, annulation et retrait de l’état local vérifiés. Ce test ne couvre ni Fichiers ni Safari sur appareil réel.
- Supabase en lecture seule. Registre retourné de 10 entrées dont activity_accounts 20261222085053, feature_daily 20261227142405 et feature_summary 20261227142903. Versions distinctes des préfixes Git. Aucune migration rejouée.
- PostgreSQL local PGlite 0.6.4 en mémoire, identité administrateur simulée. Passer à node tests/archive-12m.mjs un fichier SQL local contenant uniquement les cinq définitions pg_get_functiondef indiquées en tête du test, dans cet ordre, séparées par des points-virgules. Même transaction et horloge pour les trois mesures. 57 événements synthétiques, dont doublons, erreur, données hors période et activité récente. Après premier nettoyage 56 événements retirés, 1 brut conservé, 36 archives. Après second nettoyage 0 retrait, mêmes effectifs. Égalité intégrale du JSON admin_feature_daily(365,false,false) avant et après chaque passage. Portée limitée aux statistiques Fonctionnalités et à ce scénario.
- Sauvegarde quotidienne PostgreSQL vers R2, [exécution réussie](https://github.com/Daniel-Le-Petit/GoeloRides/actions/runs/52963621315). Restauration non démontrée. Avant nettoyage réel, récupérer le dernier dump privé, contrôler son contenu avec pg_restore --list, restaurer sur PostgreSQL 17 isolé compatible Supabase, vérifier schémas, effectifs, archives et rapport annuel. Vérifier séparément les objets Storage.

## Checklist sur iPhone physique • en attente

Utiliser une préproduction isolée approuvée avec inscriptions de test et sans notifications réelles. Consigner date, appareil, version iOS, URL, commit et captures anonymisées.

- [ ] Dans Safari déconnecté, ouvrir la sortie depuis la liste puis vérifier le lien direct parcours.html?id=c_7b004427302342b4, le titre, la date, le lieu et la carte.
- [ ] Ouvrir « Mon niveau ». Vérifier Groupe Blanc, Découverte, 16,8 km, 200 m D+, 18–22 km/h et l’absence de mention « niveau requis » tant que le champ est vide. Contrôler la lisibilité en portrait et avec clavier ouvert.
- [ ] Toucher le bouton GPX. Confirmer le téléchargement sans erreur. Dans Fichiers > Téléchargements, vérifier extension et taille, ouvrir le fichier et noter si iOS propose seulement le partage. Dans ce cas laisser la prévisualisation native non validée. Contrôler le tracé dans un lecteur GPX compatible.
- [ ] Toucher Je participe, saisir uniquement un pseudo inédit et confirmer sans compte ni e-mail. Vérifier la confirmation et une seule inscription après rechargement.
- [ ] Annuler depuis le même navigateur, recharger et vérifier le retour à l’état initial, y compris le compteur et la liste.
- [ ] Refaire depuis l’écran d’accueil si la PWA est installée. Noter séparément les résultats Safari et PWA.
