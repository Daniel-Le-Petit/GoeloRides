# Observations des parcours utilisateurs

Le suivi public couvre Accueil, Sorties, Fiche sortie, Groupes, Infos pratiques et Album. Il réutilise la RPC `activity_event_log` et l'enveloppe déjà disponible `RIDE_INFO_OPENED`, avec `metadata.analytics_version = 1`. Aucune nouvelle table, permission de lecture publique ou migration n'est nécessaire. Les anciens événements sans ce marqueur conservent leur sens.

`analytics_action` distingue `page` (page ouverte), `available` (bloc présent et affichable), `exposed` (au moins 50 % du bloc ou de la hauteur de l'écran pendant une seconde continue), `used` (interaction/résultat) et `navigation` (destination et emplacement du lien). Une exposition n'est pas une preuve de lecture. Les événements sont dédupliqués par fonctionnalité, action et résultat pour chaque affichage de page. Le retour BFCache démarre un nouvel affichage.

Les résultats GPX distinguent un fichier préparé d'un simple lien ouvert. Les votes réussis exigent une réponse serveur ; leurs valeurs, textes libres et identifiants de vote ne sont pas journalisés ici. Le comparateur de niveau journalise son utilisation sans les valeurs saisies. Les tentatives et confirmations de participation existantes restent la source des étapes d'inscription : aucune modification de cette fonctionnalité.

Les métadonnées ajoutées contiennent des clés de fonctionnalités connues, la page, l'identifiant aléatoire d'affichage, éventuellement l'identifiant de sortie, et une provenance sans paramètres d'URL. Aucun contenu de formulaire ou jeton de participation n'est ajouté. Les robots déclarés, navigateurs automatisés et visites localhost ne produisent pas ce nouveau suivi. Cela ne détecte pas tous les robots.

Les autres vues du Dashboard lisent au plus 5 000 événements accessibles sur 30 jours, avec pagination et borne temporelle fixe. Si la vue est inaccessible, la RPC existante fournit au plus 200 traces ; cette couverture limitée est annoncée. Le filtre 7/30 jours ne garantit pas qu'une période soit complète : un nettoyage ou une suppression peut réduire l'historique.

Les parcours d'un même identifiant navigateur sont séparés après 30 minutes d'inactivité. Les compteurs ne sont pas des visiteurs uniques. Le dénominateur de visibilité utilise les blocs réellement proposés, pas la seule visite d'une page. Les données historiques sans nouveau suivi ne permettent pas de calculer une absence d'exposition. Les suggestions de visibilité n'apparaissent qu'à partir de cinq parcours concernés ; elles sont des pistes, pas des diagnostics. Une interaction précédant une inscription ne démontre pas un lien causal.

Tests : `node --test goelorides-tests/tests/unit/*insights.test.cjs goelorides-tests/tests/unit/feature-tracking.test.cjs goelorides-tests/tests/unit/activity-registration.test.cjs goelorides-tests/tests/unit/guest-pseudo*.test.cjs`.


## Fonctionnalités — statistiques quotidiennes

Avant de publier la page, appliquer `supabase/migrations/20261223120000_feature_daily.sql`.
Cette migration ajoute une RPC et sa fonction privée. Elle ne modifie aucune ligne historique.
La RPC vérifie le rôle admin dans profiles. Elle ne retourne aucun identifiant de visiteur.
Si elle échoue, la page signale l’erreur sans utiliser le journal récent.

Les bornes suivent les jours civils de Paris, aujourd’hui inclus. Pour 12 mois, on commence
le lendemain de la date anniversaire. Seules les traces dans la fenêtre interviennent.
Les parcours sans identifiant navigateur ne sont pas reconstructibles. Une interruption
de 30 minutes ou plus sépare deux parcours. Une trace du compte administrateur courant ou
un signal d’automatisation exclut par défaut le parcours concerné en entier. Une visite
entièrement anonyme ne peut pas être attribuée à un compte. Les robots bloqués avant
la collecte ne peuvent pas être réintégrés.

La couverture compte les jours avec une trace de suivi après filtrage, sans garantir
des journées complètes. Chaque couple parcours et fonctionnalité est attribué au jour
de sa première disponibilité explicite. Une exposition ou une utilisation sans disponibilité
dans la période reste hors des compteurs de la carte. Le total des parcours suivis inclut
aussi les parcours sans bloc proposé. Une interaction après visibilité exige un horodatage
strictement postérieur. Un résultat de participation ne crée pas de clic supplémentaire.

### Conservation lors du nettoyage manuel

La fonction activity_admin_cleanup conserve ses critères de nettoyage du journal.
Dans la même transaction, elle transfère les seules mesures utiles de chaque ligne
retirée vers activity_private.feature_archive. Un échec annule toute l’opération.
Ne jamais lancer le nettoyage pour initialiser le suivi. Les lignes encore présentes
sont déjà lues avec l’index created_at. Aucune copie initiale ni tâche publique
supplémentaire n’est nécessaire.

Le serveur regroupe les mesures identiques par tranche de 15 minutes en gardant
leurs deux horodatages extrêmes. Une tranche est plus courte que le délai de
séparation de 30 minutes et ne traverse pas minuit à Paris. Les extrémités suffisent
pour reconstruire les coupures, la première visibilité et les interactions avant
une confirmation ou après une visibilité. La RPC réunit ces bornes et les traces
actuelles avant de reconstruire les parcours, filtrer et agréger par jour.
Ces mesures ne permettent pas de reproduire un journal exhaustif ni les futurs tunnels.

Aucun texte libre, nom, URL, adresse réseau ou agent utilisateur n’est archivé.
Les identifiants de navigateur, compte et sortie sont hachés pour les rapprochements.
Ces données restent pseudonymisées et relèvent des obligations de protection des données.
La table privée n’est accessible ni aux visiteurs ni aux clients authentifiés.
En cas de demande d’effacement, inclure l’archive dans le traitement, notamment les
clés account et sid calculées par feature_point. Une suppression directe du journal
ne crée pas d’archive et ne retire pas les mesures déjà transférées.

La lecture exclut immédiatement les mesures hors des 12 mois civils glissants.
Leur suppression physique a lieu au prochain nettoyage manuel. Sans nettoyage,
elles peuvent donc subsister plus longtemps. Aucun ordonnanceur n’est installé
par la migration. Pour une purge quotidienne indépendante, planifier uniquement la
suppression des lignes expirées de feature_archive, jamais le nettoyage du journal.

### Vérification locale

Pour le test isolé, installer @electric-sql/pglite dans un
dossier temporaire puis exécuter depuis la racine du dépôt
`NODE_PATH=/tmp/grtest/node_modules node goelorides-tests/tests/sql/feature-daily.cjs`
si le préfixe npm choisi est /tmp/grtest.

### Synthèse des fonctionnalités

Appliquer ensuite `20261224120000_feature_summary.sql`. La RPC conserve ses paramètres.
Elle calcule séparément la fenêtre précédente avec les mêmes filtres, jusqu’à la même
heure de Paris. Si la borne coupe une tranche archivée compressée, le comparatif
est indisponible. La vue annuelle reste sans comparaison faute de deuxième année.

La visibilité globale divise la somme des parcours visibles par fonctionnalité par
celle des parcours disponibles. L’interaction rapporte les utilisations après visibilité
aux visibilités. Les écarts relatifs exigent une base positive, une trace chaque jour
et au moins 30 parcours distincts pertinents dans chaque fenêtre. Ce seuil ne garantit
pas une couverture complète. La carte À surveiller regroupe les trois diagnostics qui appellent une vérification.

### Tableau des fonctionnalités

Le tableau et les cartes mobiles utilisent les mêmes mesures et les mêmes règles de tri.
La colonne Interactions compte tous les parcours avec utilisation. Le taux ne retient que
les utilisations postérieures à une visibilité. L’évolution compare ce taux à celui de
la période précédente selon les règles de la synthèse, par fonctionnalité. Une valeur
indisponible reste en fin de tri. Les fonctionnalités sans disponibilité sont regroupées.

Pour la participation, le détail rapporte les parcours avec un clic suivi d’une inscription
aux parcours avec clic. Quand le clic ne contient pas de référence de sortie, la confirmation
est rapprochée au niveau du parcours uniquement. Pour les autres fonctionnalités, cette
succession ne permet pas de mesurer la réussite de leur objectif propre.

### Diagnostic automatique

Les paramètres de départ sont des choix éditoriaux modifiables dans
`diagnosticConfig` de `js/goelo-admin-activity.js`. Ils ne constituent pas des
normes statistiques. Les valeurs sont exprimées en proportions.

| Profil | Peu découverte sous | Visibilité cible | Interaction cible |
| --- | ---: | ---: | ---: |
| Information | 30 % | 60 % | ignorée |
| Navigation | 20 % | 40 % | 5 % |
| Action | 30 % | 50 % | 10 % (participation 5 %) |

Chaque fonctionnalité suit les règles dans cet ordre.

1. Sous 30 parcours disponibles, afficher Données insuffisantes ou Nouveau suivi
   pendant les 14 premiers jours à partir de la date d’ajout du code (commits
   9d8f4e0 et afa793e). La date de référence est la fin de période fournie
   par le serveur. Une absence de données seule ne permet pas de dater le suivi.
2. À partir de 10 % des parcours disponibles avec erreur, afficher À investiguer.
   Une erreur ne permet pas à elle seule d’identifier la cause.
3. En dessous du seuil de découverte, afficher Peu découverte. Entre ce seuil et
   la cible de visibilité, afficher À optimiser.
4. Si la visibilité atteint la cible, les contenus informatifs sont Performants.
   Pour les autres profils, exiger 30 parcours visibles, puis comparer le taux
   d’interaction après visibilité à la cible pour choisir À optimiser ou Performante.

La ligne indique l’effectif du critère décisif. Le statut ne mesure ni satisfaction,
ni conversion finale. Aucun nouvel événement n’est collecté.
