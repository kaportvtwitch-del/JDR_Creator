const {
  SlashCommandBuilder,
  EmbedBuilder
} = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_help")
    .setDescription("Affiche l'aide du système JDR (MJ et joueurs)"),

  async execute(interaction) {

    const embed = new EmbedBuilder()
      .setTitle("📘 Aide du système JDR")
      .setColor(0x00AEFF)
      .setDescription("Voici les commandes et le fonctionnement pour les MJ et les joueurs 👇\n\n🎛️ Tout est aussi accessible en boutons avec `/jdr_panel`")

      // ======================
      // MJ : JOUEURS
      // ======================
      .addFields({
        name: "🎲 MJ — Joueurs",
        value:
          "`/jdr_joueur_add` → Ajouter un joueur à un JDR\n" +
          "`/jdr_joueur_del` → Retirer un joueur d’un JDR\n" +
          "`/jdr_joueur_list` → Liste des joueurs d’un JDR"
      })

      .addFields({
        name: "🎙️ MJ secondaire",
        value:
          "`/jdr_mj2_add` · `/jdr_mj2_del` → Désigner / retirer (MJ principal ou gestionnaire)\n" +
          "`/jdr_mj2_list` → Voir les MJ d’un JDR\n" +
          "✔ Il gère les joueurs, les groupes et les sessions ; les annonces de ses sessions l’affichent comme MJ"
      })

      // ======================
      // MJ : GROUPES
      // ======================
      .addFields({
        name: "👥 MJ — Groupes",
        value:
          "`/jdr_groupe_add` · `/jdr_groupe_del` · `/jdr_groupe_list` → Groupes de joueurs d’un JDR\n" +
          "`/jdr_groupe_joueur_add` · `/jdr_groupe_joueur_del` → Joueurs d’un groupe (rôle `@jdr_groupe` donné automatiquement)\n" +
          "`/jdr_groupe_salon_add` → Salons privés d’un groupe (texte, vocal ou fil dans le général, au choix aussi à la création)\n" +
          "`/jdr_groupe_fil` → Relier un fil existant à un groupe, ou le détacher\n" +
          "✔ Si le JDR a des groupes, `/jdr_session_add` demande le groupe, et le rôle du groupe est mentionné"
      })

      // ======================
      // MJ : SESSIONS
      // ======================
      .addFields({
        name: "🗓️ MJ — Sessions",
        value:
          "`/jdr_session_add` → Planifier une session (date, durée, description)\n" +
          "`/jdr_session_edit` → Modifier une session (avec son numéro `#id`)\n" +
          "`/jdr_session_del` → Supprimer une session\n" +
          "`/jdr_session_list` → Voir tes sessions à venir (avec leur `#id`)\n✔ Le n° de session (« Session 48 ») suit tout seul ; corrige-le avec l’option `numero`\n\n" +
          "`/jdr_sondage_add` · `/jdr_sondage_valider` → Sonder les joueurs sur une date, puis créer la session\n" +
          "✔ Chaque ajout, modification ou annulation est annoncé aux joueurs\n" +
          "✔ Un conflit de créneau (joueur déjà pris) t’est signalé"
      })

      // ======================
      // MJ : PRÉSENTATION & ANNONCES
      // ======================
      .addFields({
        name: "📣 MJ — Présentation et annonces",
        value:
          "`/jdr_profil` → Style, statuts (en cours / à venir, recrutement ouvert / fermé) et description de ton JDR\n" +
          "`/jdr_style_liste` → Voir les styles disponibles\n" +
          "`/jdr_rappel` → Activer / désactiver les rappels (24h et 1h avant)\n" +
          "`/jdr_annonce_salon` → Définir le salon d’annonces de ton JDR (parmi les salons de sa catégorie)"
      })

      // ======================
      // ASTUCES
      // ======================
      .addFields({
        name: "💡 Astuces",
        value:
          "• Date : `JJ/MM/AAAA HH:mm` (heure de Paris), ex : `20/12/2026 20:30`\n" +
          "• Durée : `3h`, `2h30` ou `90min`\n" +
          "• `forcer: True` valide une session malgré un conflit de créneau\n" +
          "• `\\n` dans une description = retour à la ligne"
      })

      // ======================
      // JOUEURS
      // ======================
      .addFields({
        name: "🎭 Joueurs",
        value:
          "• Une annonce avec mention de ton rôle `Joueur_nomduJDR` est postée dans le salon « annonces » à chaque nouvelle session\n" +
          "• Réponds avec les boutons Présent / Absent / Peut-être, et vote aux sondages de date\n" +
          "• Des rappels sont envoyés 24h puis 1h avant (si ton MJ les a activés)\n" +
          "• Le calendrier et la liste des JDR sont consultables dans leurs salons dédiés"
      })

      // ======================
      // FONCTIONNEMENT
      // ======================
      .addFields({
        name: "⚙️ Fonctionnement du système",
        value:
          "• Un JDR crée 2 rôles automatiquement :\n" +
          "  - `MJ_nomduJDR`\n" +
          "  - `Joueur_nomduJDR`\n\n" +
          "• Un MJ ne peut gérer QUE ses JDR"
      })

      .setFooter({ text: "Système JDR Bot • Help Panel" });

    return interaction.reply({
      embeds: [embed],
      ephemeral: true
    });
  }
};
