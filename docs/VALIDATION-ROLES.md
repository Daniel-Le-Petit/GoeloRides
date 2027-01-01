# Intervention proposée sur les rôles

Aucune exécution automatique. Accord explicite requis pour la migration et pour la publication du site. Les fichiers SQL sont dans `supabase/proposals/`. Le site sert le contenu du dépôt. Garder les exports privés hors dépôt et hors racine du site.

## Avant intervention

1. Confirmer le projet, le commit relu, l’accès SQL de secours et la disponibilité d’une sauvegarde restaurable. La restauration du dump R2 reste à démontrer. Suspendre les modifications concurrentes des fonctions et des droits pendant l’intervention.
2. Sur une copie isolée puis juste avant l’intervention autorisée, lancer `roles-preflight.sql` en lecture seule. La requête compare sept définitions et vérifie les droits directement concernés et l’activation RLS. Une valeur NULL ou une erreur impose de revoir les écarts. Conserver la valeur intégrale de rollback_sql dans un fichier privé, sans guillemets JSON. Vérifier début, fin et absence de troncature. Ne pas l’exécuter à cette étape.
3. Revoir séparément les politiques de ligne, le rôle par défaut user et les habilitations avec le responsable. Confirmer que les Ride Leaders déjà habilités conservent création et modification et que la suppression est réservée aux admins. Aucun changement de métadonnées des comptes dans ce lot.
4. En laboratoire, utiliser Node et @electric-sql/pglite 0.6.4 depuis la racine. Pour le cycle complet, exporter uniquement les sept définitions pg_get_functiondef listées dans le contrôle initial, séparées par des points-virgules, avec _goelo_jwt_is_admin en premier. Relire le fichier puis lancer `node tests/roles.mjs /chemin/prive/avant.sql`. Sans fichier, seuls les contrôles du correctif sont exécutés. La simulation utilise des profils fictifs et une authentification simplifiée.

## Intervention après accord

1. Appliquer une seule fois le contenu relu de `roles.sql` dans une session dédiée avec arrêt sur erreur. En cas d’erreur avant validation de la transaction, exécuter ROLLBACK si elle est encore ouverte. Ne pas rejouer les anciennes migrations.
2. Exécuter `roles-check.sql`. Attendre quatre valeurs vraies. Ce contrôle de structure complète les essais fonctionnels. Il ne prouve pas à lui seul les autorisations effectives.
3. En préproduction, vérifier avec des sessions distinctes admin, Ride Leader avec et sans habilitation, utilisateur standard et visiteur. Réserver les essais d’écriture aux données fictives. Vérifier refus de modification du rôle, édition normale du profil, accès admin, refus pour tout autre rôle et inscription invité. Le test local vérifie les contrôles d’entrée des RPC avec paramètres invalides. Il ne réalise pas de suppression de sortie.
4. Après accord de publication, vérifier les scripts d’authentification servis, la reconnexion, la visibilité des écrans et la fiche #17. Consigner commit, date, résultats et erreurs sans données personnelles. Ne lancer aucun nettoyage.

## En cas de régression

Suspendre la publication en cas de refus admin inattendu, de perte d’accès légitime ou d’autorisation indue. Si seule l’interface est touchée, rétablir la version précédente du site en conservant la protection serveur. Favoriser un correctif ciblé côté serveur. Un retour SQL complet réintroduit les deux risques P0.

Après accord pour ce retour, limiter les accès pendant l’opération et vérifier qu’aucune autre modification n’est intervenue. Exécuter uniquement le fichier privé capturé pour cette intervention. Relancer le contrôle préalable et comparer le résultat à la capture d’origine. Vérifier les accès, maintenir les opérations sensibles suspendues et rouvrir les P0. Ce retour restaure uniquement les fonctions et droits concernés. Il ne restaure aucune donnée métier.
