# Sessions & calendrier (ajout)

## Installation
1. Exécuter `sql/jdr_sessions.sql` sur la base MySQL (nouvelles tables uniquement, rien d'existant modifié ; relançable sans risque).
2. Redémarrer le bot : les nouvelles commandes sont déployées automatiquement.
3. Dans Discord : `/jdr_calendrier_set salon:#calendrier` (gestionnaire/admin), puis `/jdr_cm_add` pour les rôles CM.

## Commandes
- `/jdr_session_add` jdr, titre, date (JJ/MM/AAAA HH:mm, heure de Paris), duree (3h, 2h30, 90min), description, [forcer]
- `/jdr_session_edit` id + options à changer, [forcer]
- `/jdr_session_del` id
- `/jdr_session_list` [jdr]
- `/jdr_session_semaine` [semaine] [annee] : sessions d'une semaine ISO avec descriptifs (gestionnaires, admins, CM)
- `/jdr_calendrier_set` salon
- `/jdr_cm_add`, `/jdr_cm_del`, `/jdr_cm_list` : rôles CM (gestionnaires/admins)
- `/jdr_rappel` jdr etat:ON|OFF : rappels 24h puis 1h avant chaque session, avec mention des joueurs (ON par défaut)
- `/jdr_profil` jdr [style] [description] : style (liste prédéfinie, modifiable dans `src/config/styles.js`) et descriptif du JDR ; sans option, affiche l'actuel
- `/jdr_liste_send` salon : publie la liste des JDR groupée par style (nom, MJ, descriptif), mise à jour automatique (gestionnaires/admins)
- `/jdr_help` : aide MJ et joueurs (commandes staff retirées) ; `/jdr_help_staff` : aide admins / gestionnaires / CM (refusée aux MJ et joueurs)
- `/jdr_style_add` emote nom · `/jdr_style_delete` nom · `/jdr_style_liste` : gérer les styles de JDR (gestionnaires/admins ; la liste est ouverte à tous)
- `/jdr_annonce` [salon] : salon d'annonces général (« Session en cours ! » au début de chaque session, lives Twitch) — gestionnaires/admins
- `/jdr_twitch_add` streamer (pseudo ou lien) · `/jdr_twitch_delete` · `/jdr_twitch_liste` · `/jdr_twitch_terme` [terme] : notifications de lives Twitch — gestionnaires/admins
- `/jdr_panel` [publier] : panel à boutons, menus et formulaires qui reprend toutes les fonctions (`publier:True` pose un bouton d'ouverture dans le salon, staff)
- `/jdr_proprietaire` jdr nouveau : change le MJ propriétaire (rôle MJ transféré, base corrigée) — gestionnaires/admins
- `/jdr_historique` jdr [annee] : sessions d'un JDR sur une année, avec total — gestionnaires/admins
- `/jdr_annonce_salon` jdr salon : salon d'annonces/rappels d'un JDR, mémorisé par identifiant

## Liste des JDR
Le ou les messages se mettent à jour tout seuls (vérification chaque minute, modification seulement si le contenu change) :
création d'un JDR (apparaît sous « Sans style défini » tant que le MJ n'a pas choisi), suppression, changement de style ou de description.

## Droits
- MJ (rôle MJ ou propriétaire du JDR) : uniquement les sessions et réglages de ses JDR
- Gestionnaires / admins : tous les JDR
- CM : lecture seule via `/jdr_session_semaine`

## Contrôles de droits ajoutés sur l'existant
- `/jdr_delete`, `/jdr_list` et les boutons de suppression (delete_jdr_ / confirm_delete_) : gestionnaires et admins
- `/jdr_gestion_add`, `/jdr_gestion_del`, `/jdr_gestion_list` : admins uniquement
- `/jdr_joueur_list` : MJ du JDR (propriétaire ou rôle MJ), gestionnaires et admins

## Styles de JDR
Les 10 styles par défaut (`src/config/styles.js`) sont installés dans la base la première fois, puis gérés par `/jdr_style_*` (24 maximum, un seul émoji standard).
Supprimer un style : les JDR concernés repassent « sans style » (catégorie remise à ❔).

## Annonce générale
`/jdr_annonce salon:#salon` : un message « Session en cours ! » (JDR, titre, description) part au début de chaque session,
indépendamment des rappels de chaque JDR (même désactivés). Sans salon défini, rien n'est envoyé ni consommé.

## Rôles notifiés (début de session / live Twitch)
- `/jdr_notification_session role:@rôle` : ce rôle est mentionné dans « Session en cours ! »
- `/jdr_notification_twitch role:@rôle` : ce rôle est mentionné dans l'annonce d'un live Twitch
- `retirer:true` supprime la mention ; sans option, la commande affiche le rôle actuel.
Réservé aux admins et gestionnaires (aussi dans le panel Gestion → « 🔔 Rôles notifiés »).
Le rôle doit être mentionnable, ou le bot doit avoir la permission « Mentionner @everyone, @here et tous les rôles ».
Les colonnes `twitchRoleId` / `sessionRoleId` sont créées automatiquement au premier accès.

## Notifications Twitch
1. Créer une application sur https://dev.twitch.tv/console (gratuit), puis copier son **Client ID** et générer un **Client Secret**.
2. Ajouter dans les variables d'environnement du bot (Hostinger) : `TWITCH_CLIENT_ID` et `TWITCH_CLIENT_SECRET`, puis redémarrer.
3. `/jdr_annonce` (salon), `/jdr_twitch_terme` (terme), `/jdr_twitch_add` (streamers).
Un live est annoncé une seule fois s'il est dans la catégorie « Tabletop RPGs » (JDR sur table) ET que le terme figure dans son titre OU ses tags
(vérification chaque minute). Catégories reconnues : `src/config/twitch.js`.

## Plusieurs MJ sur un JDR
Tout membre qui a le rôle MJ du JDR (ajouté à la main) gère ce JDR comme son propriétaire : sessions, profil, rappels, annonces, joueurs.
Le propriétaire (`/jdr_proprietaire`) reste celui affiché comme MJ dans la liste des JDR.

## Messages
Toutes les réponses de commandes et du panel sont éphémères (visibles par leur auteur seul).
Seuls les messages destinés à un salon restent publics : annonces, rappels, calendrier, liste des JDR, notifications Twitch.

## Salon d'annonces d'un JDR
Un MJ ne peut choisir qu'un salon de la catégorie de son JDR ; gestionnaires et admins peuvent choisir n'importe quel salon.

## Panel (`/jdr_panel`)
Les sections affichées dépendent des droits : Mes sessions (tout le monde), MJ, Semaine (CM), Gestion, Admin.
Chaque bouton lance la vraie commande avec les mêmes contrôles de droits : le panel ne peut rien faire de plus qu'une commande.
Les boutons de l'ancienne ébauche (`panel_admin`, `panel_gestion`, `panel_mj`, `back_panel`) sont redirigés vers ce panel.

## Nom des catégories
Format `╣<émote du style>╠═╣NOM DU JDR ╠═══`. Émote par défaut : ❔ (sans style, voir `src/config/styleDefaults.js`).
- Changer le style (`/jdr_profil` ou panel) renomme la catégorie.
- Les catégories encore « brutes » (JDR existants ou tout juste créés) sont décorées automatiquement dans la minute.
- Une catégorie déjà décorée n'est jamais renommée automatiquement. Discord limite à 2 renommages / 10 min par salon.

## Suppression d'un JDR
Supprime aussi ses sessions (passées et à venir), rappels, réglages et profil (`deleteJdr` dans `jdrRepository.js`).

## Salon d'annonces
Si aucun salon n'est défini, il est retrouvé via « annonces » dans son nom (dans la catégorie du JDR),
puis son identifiant est mémorisé : un renommage ultérieur ne casse plus rien.

## index.js
Une ligne a été ajoutée dans index.js (après l'événement interactionCreate) :

    require("./src/utils/scheduler")(client);

Elle lance les rappels (vérification chaque minute) et le rafraîchissement horaire du calendrier.


## Accès staff / modérateurs / gestionnaires aux salons
`/jdr_staff_add`, `/jdr_modo_add` (admins) définissent les rôles ; les gestionnaires restent gérés par `/jdr_gestion_add`.
Ces trois types de rôles voient les catégories et salons de tous les JDR (nouveaux et existants, salons de groupe compris),
avec les droits de leur rôle sur le serveur. Ils ne gagnent aucun droit supplémentaire dans le panel.
Après la mise à jour, lancer une fois `/jdr_acces_sync` (à relancer aussi si les permissions d'un de ces rôles changent).

## MJ secondaire
`/jdr_mj2_add` / `_del` (MJ principal ou gestionnaire), `/jdr_mj2_list`.
Il gère joueurs, groupes et sessions (pas le profil, les rappels ni le salon d'annonces).
Il ne reçoit pas le rôle MJ : son accès est posé sur la catégorie du JDR.
Les annonces d'une session qu'il a créée l'affichent comme MJ ; sinon c'est le MJ principal.

## Salons de groupe
`/jdr_groupe_add` et `/jdr_groupe_salon_add` : options `salon_texte` et `salon_vocal` (oui par défaut), `fil` (non par défaut).
`fil` crée un fil privé dans le salon général du JDR (salon textuel dont le nom contient « general ») : le bot y ajoute les MJ et les joueurs du groupe.
Avec `fil`, le salon texte n'est créé que si `salon_texte` est demandé.
`/jdr_groupe_fil` relie un fil déjà existant du JDR à un groupe, ou le détache. Un fil relié n'est jamais supprimé avec le groupe (seule la suppression du JDR, donc de ses salons, l'emporte).
(L'ancienne option `sans_salons` est remplacée : mettre les deux à non.)
