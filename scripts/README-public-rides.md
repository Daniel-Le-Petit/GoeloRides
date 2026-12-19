# Sorties publiques

Depuis la racine d’une copie propre avec Node 22 ou 24, exécuter
`node scripts/build-rides.test.mjs`, puis `node scripts/build-rides.mjs`.
Le dossier public-build doit être absent au démarrage. Il contient le site
statique, les pages sortie-ID.html et le sitemap. Ne pas le versionner.

Le déploiement Render doit utiliser cette commande et publier ./public-build
(voir render.yaml). Vérifier les réglages effectifs du service avant activation.
Une erreur de lecture Supabase produit un site sans fiches statiques. Les
liens historiques parcours.html?id=... et la liste dynamique restent disponibles.

Seules les sorties actives, publiques et à venir avec un départ valide
en heure de Paris sont retenues. Les intitulés, groupes, lieux et villes
doivent convenir à une diffusion publique. Les photos de profil, listes
de participants, descriptions libres, traces GPS et contacts ne sont pas exportés.

Une fiche statique reste visible jusqu'au prochain déploiement réussi.
Après un retrait urgent, relancer immédiatement le déploiement et contrôler
la disparition de la fiche et de son URL dans le sitemap. Les caches tiers
peuvent conserver un aperçu. En cas de besoin de retrait immédiat garanti,
ne pas activer la génération statique.

## Actualisation facultative

Après un premier déploiement réussi, vérifier /rides-version.txt. Sur main,
le workflow refresh-public-rides.yml est désactivé par défaut. Pour l'activer
dans les limites des quotas gratuits, définir le secret GitHub
RENDER_RIDES_DEPLOY_HOOK avec le hook de déploiement de ce site puis la
variable ENABLE_RIDE_REFRESH à true. Ne jamais publier le hook dans le dépôt.
Le workflow vérifie les changements toutes les six heures et sur demande.
Il ne déclenche Render que si l'empreinte des données publiques a changé.
En cas de panne de lecture, la vérification échoue sans déclencher le hook.
Sans cette automatisation, chaque modification nécessite un redéploiement.
