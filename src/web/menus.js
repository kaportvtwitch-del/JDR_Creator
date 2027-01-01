// ==================================================
// Menus du panel web : chaque commande du bot est rangée dans un menu et un sous-menu.
// Niveaux : admin (Administrateur Discord) > staff (admin + rôles gestionnaires) > mj > cm > all
// « week » = planning de la semaine : gestionnaires, CM, MJ et joueurs ; « player » = joueurs d’un JDR ; « recrut » = spectateurs, week, membres qui voient le forum, ou tous si la liste est sur un site ; « ticket » = rôles qui gèrent les tickets, et admins
// Les commandes revérifient elles-mêmes les droits : ce classement ne fait que l'affichage + une 1re barrière.
// Les noms en « __ » sont des vues spéciales du panel : tableaux avec boutons (JDR, sessions, joueurs, styles, rôles, streamers, flux RSS, réseaux sociaux, tickets) et calendrier de la semaine.
// Les commandes qui restent dans la liste servent aux boutons de ces tableaux (droits) : le panel n'en affiche plus le formulaire.
// ==================================================
const MENUS = [
  {
    id: "admin", label: "Admin", icon: "👑", level: "admin",
    groups: [{ id: "config", label: "Configuration", icon: "⚙️" }, { id: "commu", label: "Communauté", icon: "💬" }], // sous-menus à déplier ; chaque section indique le sien
    sections: [
      { id: "roles", group: "config", label: "Gestion des rôles", icon: "🧩", commands: ["__roles_sync", "__roles_mjrole", "__roles_gestion", "__roles_staff", "__roles_modo", "__roles_cm", "__roles_spec", "jdr_acces_sync", "jdr_mjrole_list", "jdr_mjrole_add", "jdr_mjrole_del", "jdr_gestion_list", "jdr_gestion_add", "jdr_gestion_del", "jdr_staff_list", "jdr_staff_add", "jdr_staff_del", "jdr_modo_list", "jdr_modo_add", "jdr_modo_del", "jdr_cm_list", "jdr_cm_add", "jdr_cm_del", "jdr_spec_list", "jdr_spec_add", "jdr_spec_del"] },
      { id: "permmj", group: "config", label: "Permissions des MJ", icon: "🔑", commands: ["__permmj"] },
      { id: "accueil", group: "config", label: "Accueil et départs", icon: "👋", commands: ["__welcome"] },
      { id: "calendrier", group: "config", label: "Intégration site/Discord", icon: "🔗", commands: ["__calendrier", "jdr_calendrier_set", "jdr_liste_send"] },
      { id: "rss", group: "config", label: "Flux RSS", icon: "📰", commands: ["__rss"] },
      { id: "logs", group: "config", label: "Logs", icon: "📋", commands: ["__logs"] },
      { id: "transfert", group: "config", label: "Transfert du serveur", icon: "🚚", commands: ["__transfert"] },
      { id: "notifs", group: "commu", label: "Notifications", icon: "🔔", commands: ["__notifs", "jdr_notification_recrutement", "jdr_annonce", "jdr_notification_twitch", "jdr_notification_session", "jdr_twitch_terme"] },
      { id: "planning", group: "commu", label: "Planning de la semaine", icon: "🗓️", commands: ["__planning", "jdr_planning"] },
      { id: "forum", group: "commu", label: "Forum des JDR", icon: "📚", commands: ["__forum", "jdr_forum_set", "jdr_forum_sync"] },
      { id: "fichesmj", group: "commu", label: "Fiches des MJ", icon: "🎙️", commands: ["__mjcards"] },
      { id: "reseaux", group: "commu", label: "Réseaux sociaux", icon: "📱", commands: ["__reseaux"] },
      { id: "message", group: "commu", label: "Messages du bot", icon: "✉️", commands: ["__messages"] },
      { id: "tickets", group: "commu", label: "Tickets", icon: "🎫", commands: ["__tickets"] },
      { id: "vocaux", group: "commu", label: "Vocaux temporaires", icon: "🔊", commands: ["__voice"] }
    ]
  },
  {
    id: "tickets", label: "Tickets", icon: "🎫", level: "ticket",
    sections: [
      { id: "ouverts", label: "Tickets ouverts", icon: "📬", commands: ["__tickets_ouverts"] },
      { id: "archives", label: "Archives", icon: "🗃️", commands: ["__tickets_archives"] }
    ]
  },
  {
    id: "staff", label: "Gestion", icon: "🛠️", level: "staff",
    sections: [
      { id: "jdr", label: "JDR", icon: "🎭", commands: ["__jdrs", "jdr_create", "jdr_proprietaire", "jdr_historique"] },
      { id: "sessions", label: "Sessions", icon: "🗓️", commands: ["__sessions"] },
      { id: "evenements", label: "Événements", icon: "🎪", commands: ["__evenements"] },
      { id: "annonces", label: "Annonces & Twitch", icon: "📢", commands: [
        "__streamers",
        "jdr_twitch_liste", "jdr_twitch_add", "jdr_twitch_delete"
      ] },
      { id: "styles", label: "Styles", icon: "🎨", commands: ["__styles", "jdr_style_liste", "jdr_style_add", "jdr_style_delete"] }
    ]
  },
  {
    id: "mj", label: "MJ", icon: "🎲", level: "mj",
    sections: [
      { id: "sessions", label: "Sessions", icon: "🗓️", commands: ["__sessions", "__sondages", "jdr_session_add", "jdr_session_edit", "jdr_session_del", "jdr_sondage_add", "jdr_sondage_valider"] },
      { id: "joueurs", label: "Joueurs", icon: "👥", commands: ["__players", "jdr_joueur_list", "jdr_joueur_add", "jdr_joueur_del"] },
      { id: "groupes", label: "Groupes", icon: "👥", commands: ["__groups", "jdr_groupe_list", "jdr_groupe_add", "jdr_groupe_del", "jdr_groupe_joueur_add", "jdr_groupe_joueur_del", "jdr_groupe_salon_add", "jdr_groupe_fil"] },
      { id: "acces", label: "Accès aux salons", icon: "🔐", level: "mjfull", commands: ["__access"] },
      { id: "recrutement", label: "Recrutement", icon: "✋", commands: ["__recrutement"] },
      { id: "journal", label: "Journal", icon: "📖", commands: ["__journal"] },
      { id: "mj2", label: "MJ secondaires", icon: "🎙️", level: "mjowner", commands: ["__comj", "jdr_mj2_list", "jdr_mj2_add", "jdr_mj2_del"] },
      { id: "fiche", label: "Ma fiche de MJ", icon: "🪪", commands: ["__mjcard"] },
      { id: "profil", label: "Profil du JDR", icon: "📖", level: "mjfull", commands: ["__profil", "jdr_profil"] },
      { id: "rappels", label: "Rappels & annonces", icon: "⏰", level: "mjfull", commands: ["__rappels", "jdr_rappel", "jdr_annonce_salon"] }
    ]
  },
  {
    id: "semaine", label: "Joueur", icon: "🎭", level: "week",
    sections: [
      { id: "mes_sessions", label: "Mes sessions", icon: "🎲", level: "player", commands: ["__mes_sessions"] },
      { id: "semaine", label: "Sessions de la semaine", icon: "📆", commands: ["__semaine"] },
      { id: "journal_joueur", label: "Journal des parties", icon: "📖", commands: ["__journal_lecture"] }
    ]
  },
  {
    id: "recrut", label: "Rejoindre un JDR", icon: "🔎", level: "recrut",
    sections: [
      { id: "ouverts", label: "Recrutements ouverts", icon: "✋", commands: ["__recrut_ouverts"] }
    ]
  },
  {
    id: "aide", label: "Aide", icon: "📖", level: "all",
    sections: [
      { id: "aide", label: "Commandes", icon: "📖", commands: ["jdr_help"] },
      { id: "aide_staff", label: "Aide staff", icon: "🛡️", level: "cm", commands: ["jdr_help_staff"] }
    ]
  }
];

// Libellés lisibles + options à confirmer
const META = {
  jdr_gestion_list: { label: "Liste des gestionnaires", auto: true },
  jdr_gestion_add: { label: "Ajouter un gestionnaire" },
  jdr_gestion_del: { label: "Retirer un gestionnaire", danger: true },

  jdr_staff_list: { label: "Liste des rôles staff", auto: true },
  jdr_staff_add: { label: "Ajouter un rôle staff" },
  jdr_staff_del: { label: "Retirer un rôle staff", danger: true },
  jdr_modo_list: { label: "Liste des rôles modérateurs", auto: true },
  jdr_modo_add: { label: "Ajouter un rôle modérateur" },
  jdr_modo_del: { label: "Retirer un rôle modérateur", danger: true },
  jdr_mjrole_list: { label: "Rôle MJ automatique" },
  jdr_mjrole_add: { label: "Définir le rôle MJ automatique" },
  jdr_mjrole_del: { label: "Ne plus donner de rôle MJ", danger: true },
  jdr_message: { label: "Envoyer un message avec le bot" },

  jdr_acces_sync: { label: "Appliquer les accès aux JDR existants", auto: false },

  jdr_mj2_list: { label: "MJ d’un JDR" },
  jdr_mj2_add: { label: "Ajouter un MJ secondaire" },
  jdr_mj2_del: { label: "Retirer un MJ secondaire", danger: true },

  jdr_create: { label: "Créer un JDR" },
  jdr_proprietaire: { label: "Changer le propriétaire" },
  jdr_historique: { label: "Historique des sessions" },

  jdr_session_semaine: { label: "Sessions d’une semaine" },
  jdr_planning: { label: "Envoi automatique du planning" },
  jdr_annonce: { label: "Salon d’annonces général" },
  jdr_notification_session: { label: "Rôle notifié : début de session" },
  jdr_notification_twitch: { label: "Rôle notifié : live Twitch" },
  jdr_twitch_liste: { label: "Streamers surveillés", auto: true },
  jdr_twitch_add: { label: "Ajouter un streamer" },
  jdr_twitch_delete: { label: "Retirer un streamer", danger: true },
  jdr_twitch_terme: { label: "Terme des lives JDR" },

  jdr_calendrier_set: { label: "Salon du calendrier" },
  jdr_liste_send: { label: "Publier la liste des JDR par style" },

  jdr_style_liste: { label: "Liste des styles", auto: true },
  jdr_style_add: { label: "Ajouter un style" },
  jdr_style_delete: { label: "Supprimer un style", danger: true },

  jdr_cm_list: { label: "Liste des rôles CM", auto: true },
  jdr_cm_add: { label: "Ajouter un rôle CM" },
  jdr_cm_del: { label: "Retirer un rôle CM", danger: true },

  jdr_mj_perms: { label: "Appliquer les permissions des MJ à leur catégorie" },

  jdr_spec_list: { label: "Liste des rôles spectateurs", auto: true },
  jdr_spec_add: { label: "Ajouter un rôle spectateur" },
  jdr_spec_del: { label: "Retirer un rôle spectateur", danger: true },

  jdr_sondage_add: { label: "Créer un sondage de date" },
  jdr_sondage_valider: { label: "Votes et validation d’un sondage" },
  jdr_session_add: { label: "Ajouter une session" },
  jdr_session_edit: { label: "Modifier une session" },
  jdr_session_del: { label: "Supprimer une session", danger: true },

  jdr_joueur_list: { label: "Liste des joueurs" },
  jdr_joueur_add: { label: "Ajouter un joueur" },
  jdr_joueur_del: { label: "Retirer un joueur", danger: true },

  jdr_groupe_list: { label: "Groupes et leurs joueurs" },
  jdr_groupe_add: { label: "Créer un groupe" },
  jdr_groupe_del: { label: "Supprimer un groupe", danger: true },
  jdr_groupe_joueur_add: { label: "Ajouter un joueur à un groupe" },
  jdr_groupe_joueur_del: { label: "Retirer un joueur d’un groupe", danger: true },
  jdr_groupe_fil: { label: "Relier un fil existant à un groupe" },
  jdr_groupe_salon_add: { label: "Créer les salons d’un groupe" },

  jdr_profil: { label: "Style, statuts et description" },
  jdr_forum_set: { label: "Définir le forum des JDR" },
  jdr_forum_sync: { label: "Mettre à jour les sujets du forum", auto: false },
  jdr_rappel: { label: "Rappels ON / OFF" },
  jdr_annonce_salon: { label: "Salon d’annonces du JDR" },

  jdr_help: { label: "Aide générale", auto: true },
  jdr_help_staff: { label: "Aide staff", auto: true }
};

// Surcharges de champs (le type est sinon déduit de la commande Discord)
const FIELDS = {
  jdr_session_del: { id: { kind: "session" } },
  jdr_session_edit: { id: { kind: "session" } },
  jdr_delete: { id: { kind: "autocomplete" } },
  jdr_sondage_add: { dates: { kind: "datelist" } },
  jdr_sondage_valider: { autre_date: { kind: "datetime" } },
  "*": { date: { kind: "datetime" }, duree: { kind: "duration" }, description: { kind: "textarea" }, message: { kind: "textarea" } }
};


module.exports = { MENUS, META, FIELDS };
