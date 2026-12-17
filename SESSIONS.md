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

## Salon d'annonces
Si aucun salon n'est défini, il est retrouvé via « annonces » dans son nom (dans la catégorie du JDR),
puis son identifiant est mémorisé : un renommage ultérieur ne casse plus rien.

## index.js
Une ligne a été ajoutée dans index.js (après l'événement interactionCreate) :

    require("./src/utils/scheduler")(client);

Elle lance les rappels (vérification chaque minute) et le rafraîchissement horaire du calendrier.
