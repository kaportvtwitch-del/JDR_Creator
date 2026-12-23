const { SlashCommandBuilder, ChannelType } = require("discord.js");
<<<<<<< HEAD
const { isAdmin } = require("../../utils/permissions");
=======
const { isAllowed } = require("../../utils/permissions");
>>>>>>> b8b9e2a357e2fadd23939b77f6da9de40b118a9b
const { setCalendar, getCalendar } = require("../../database/sessionRepository");
const { updateCalendar } = require("../../utils/calendar");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_calendrier_set")
    .setDescription("Définir le salon du calendrier des sessions (mois en cours + suivant)")
    .addChannelOption(o =>
      o.setName("salon")
        .setDescription("Salon où afficher le calendrier")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Réservé aux administrateurs", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const channel = interaction.options.getChannel("salon");

      // nouveau salon (ou republication) => nouveau message ; l'ancien est supprimé une fois le nouveau publié
      const old = await getCalendar(interaction.guild.id);
      await setCalendar(interaction.guild.id, channel.id, null);
      const ok = await updateCalendar(interaction.client, interaction.guild.id);

      if (!ok) {
        return interaction.editReply(
          `⚠️ Salon enregistré (<#${channel.id}>) mais le calendrier n’a pas pu être publié. ` +
          "Vérifie que le bot peut voir le salon, y écrire et envoyer des intégrations."
        );
      }

      let cleanup = "";
      if (old?.messageId) {
        const oldChannel = await interaction.guild.channels.fetch(old.channelId).catch(() => null);
        const oldMessage = oldChannel?.isTextBased() ? await oldChannel.messages.fetch(old.messageId).catch(() => null) : null;
        if (oldMessage) cleanup = (await oldMessage.delete().then(() => true).catch(() => false))
          ? "\n🗑️ Ancien message du calendrier supprimé"
          : "\n⚠️ L’ancien message du calendrier n’a pas pu être supprimé (droit « Gérer les messages » ?)";
      }

      return interaction.editReply(
        `✅ Calendrier publié dans <#${channel.id}>. Il se met à jour à chaque ajout, modification ou suppression de session.${cleanup}`
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la configuration du calendrier");
    }
  }
};
