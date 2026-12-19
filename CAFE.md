# Le Café Goëlo

La page privée `cafe.html` reprend la session Supabase du site. Accès par le menu du compte ou le lien « Discussion de la sortie ». Aucun message n'est conservé dans localStorage. Les alertes restent dans la page ouverte. Le mode silencieux conserve le compteur de messages non lus.

## Installation et recette

1. Sur une base de test, vérifier que les identifiants de profiles et auth.users sont des UUID correspondant au même compte. Vérifier les colonnes profiles.pseudo, profiles.role, routes.track_name, routes.is_active et routes.front_config (JSON ou JSONB). Contrôler que les membres ne peuvent pas modifier leur rôle eux-mêmes. Les comptes sans profil et les sessions anonymes sont exclus. Les administrateurs sont identifiés par profiles.role = admin.
2. Appliquer la migration 20261219130000_cafe_goelo.sql dans une transaction. Ne pas exposer le schéma cafe_goelo via PostgREST. Vérifier la publication supabase_realtime pour public.cafe_activity. Seul un signal de changement est publié. Les contenus passent par les fonctions SQL. La vérification périodique prend le relais toutes les 45 secondes.
3. Servir la branche sur une origine de test utilisant cette base. Avec deux comptes, vérifier les réponses, mentions J’aime, lecture, sourdine et suppression. Avec un administrateur, supprimer un message tiers. Vérifier le refus en navigation privée. Dépublier une sortie de test et confirmer que son fil disparaît. Contrôler également le changement de compte, le retour arrière et la reconnexion.
4. Avant déploiement, convenir de la durée de conservation des messages et informer les membres. Les anciens messages redeviennent visibles si une sortie est republiée. La suppression d'un compte auth.users supprime ses messages, préférences et réactions.
5. Pour désactiver la fonction, revenir au front précédent et révoquer les droits EXECUTE des quatre fonctions publiques pour authenticated ainsi que SELECT sur public.cafe_activity. Conserver les tables et les messages.

## Tests isolés

Avec Node 24, installer @electric-sql/pglite et jsdom dans un répertoire de test, y copier les fichiers tests/cafe*.mjs et les lancer depuis la racine du dépôt. Les tests utilisent une base éphémère et une interface simulée. Ne jamais utiliser un compte de production pour ces tests.
