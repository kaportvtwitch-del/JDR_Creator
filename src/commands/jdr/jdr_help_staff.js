const {
  SlashCommandBuilder,
  EmbedBuilder
} = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { canViewWeek } = require("../../utils/sessionUtils");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_help_staff")
    .setDescription("Aide du staff : admins, gestionnaires et CM"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    // Réservé au staff : admins, gestionnaires et rôles CM (pas les MJ / joueurs)
    if (!(await canViewWeek(interaction))) {
      return interaction.reply({ content: "⛔ Commande réservée au staff", ephemeral: true });
    }

    const full = await isAllowed(interaction);

    // ======================
    // CM : lecture seule
    // ======================
    if (!full) {
      const cmEmbed = new EmbedBuilder()
        .setTitle("📣 Aide CM")
        .setColor(0xE67E22)
        .setDescription("Ton accès est en lecture seule 👇")
        .addFields({
          name: "📅 Sessions de la semaine",
          value:
            "`/jdr_session_semaine` → Sessions de la semaine en cours, avec leurs descriptifs\n" +
            "`/jdr_session_semaine semaine:51` → Une autre semaine (option `annee` possible)\n\n" +
            "✔ Tous les JDR sont visibles, pratique pour préparer les annonces\n" +
            "❌ Pas d’accès à la gestion des sessions"
        })
        .setFooter({ text: "Système JDR Bot • Aide CM" });

      return interaction.reply({ embeds: [cmEmbed], ephemeral: true });
    }

    // ======================
    // ADMIN / GESTIONNAIRES
    // ======================
    const embed = new EmbedBuilder()
      .setTitle("🛡️ Aide du staff")
      .setColor(0xE74C3C)
      .setDescription("Commandes réservées aux admins, gestionnaires et CM 👇\n\n🎛️ Tout est aussi disponible en boutons avec `/jdr_panel` (`publier:True` pour poser un bouton d’ouverture dans un salon)")

      .addFields({
        name: "👑 Admin (serveur)",
        value:
          "`/jdr_gestion_add` → Ajouter un rôle gestionnaire\n" +
          "`/jdr_gestion_del` → Retirer un rôle gestionnaire\n" +
          "`/jdr_gestion_list` → Liste des gestionnaires\n" +
          "`/jdr_staff_add` · `_del` · `_list` / `/jdr_modo_add` · `_del` · `_list` → Accès aux salons des JDR\n" +
          "`/jdr_acces_sync` → Appliquer ces accès (+ gestionnaires) aux JDR existants, et donner le rôle MJ aux MJ existants\n" +
          "`/jdr_mjrole_add` · `_del` · `_list` → Rôle MJ donné automatiquement aux MJ principaux et secondaires\n" +
          "`/jdr_message` → Envoyer un message avec le bot dans un salon\n" +
          "`/jdr_forum_set` · `/jdr_forum_sync` → Forum des JDR : un sujet par JDR, tags liés aux statuts et aux styles\n" +
          "`/jdr_cm_add` · `/jdr_cm_del` · `/jdr_cm_list` → Rôles CM (accès en lecture seule à `/jdr_session_semaine`)\n" +
          "`/jdr_spec_add` · `/jdr_spec_del` · `/jdr_spec_list` → Rôles spectateurs : lecture des salons des JDR + connexion aux vocaux (nouveaux JDR et JDR existants)\n\n" +
          "✔ Seuls les admins gèrent les gestionnaires, le staff, les modos, les CM et les spectateurs"
      })

      .addFields({
        name: "🛠️ Gestionnaires — JDR",
        value:
          "`/jdr_create` → Créer un JDR\n" +
          "`/jdr_delete` → Supprimer un JDR\n" +
          "`/jdr_list` → Voir tous les JDR\n" +
          "`/jdr_proprietaire` → Changer le MJ propriétaire d’un JDR\n" +
          "`/jdr_historique` → Historique des sessions d’un JDR sur une année\n\n" +
          "✔ Gèrent les sessions, le profil, les rappels et le salon d’annonces de TOUS les JDR " +
          "(mêmes commandes que les MJ : `/jdr_session_*`, `/jdr_profil`, `/jdr_rappel`, `/jdr_annonce_salon`)"
      })

      .addFields({
        name: "📅 Gestionnaires — Calendrier et listes",
        value:
          "`/jdr_calendrier_set` → Salon du calendrier (mois en cours + suivant, admin)\n" +
          "`/jdr_liste_send` → Publier la liste des JDR par style (mise à jour automatique, admin)\n" +
          "`/jdr_planning` → Envoi automatique du planning de la semaine (admin)\n" +
          "`/jdr_session_semaine` → Sessions d’une semaine avec descriptifs (pour les annonces)"
      })

      .addFields({
        name: "🎨 Styles, annonces et Twitch",
        value:
          "`/jdr_style_add` → Ajouter un style (émote + nom)\n" +
          "`/jdr_style_delete` → Supprimer un style\n" +
          "`/jdr_style_liste` → Liste des styles\n" +
          "`/jdr_annonce` → Salon d’annonces général (début de session, lives Twitch)\n" +
          "`/jdr_twitch_add` · `/jdr_twitch_delete` · `/jdr_twitch_liste` → Streamers surveillés\n" +
          "`/jdr_twitch_terme` → Terme à trouver dans le titre ou les tags du live\n" +
          "`/jdr_notification_session` → Rôle mentionné au début d’une session\n" +
          "`/jdr_notification_twitch` → Rôle mentionné quand un live est annoncé\n" +
          "(`retirer:true` supprime la mention, sans option : affiche le rôle actuel)"
      })

      .setFooter({ text: "Système JDR Bot • Aide staff" });

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
