const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { setCalendar } = require("../../database/sessionRepository");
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

    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const channel = interaction.options.getChannel("salon");

      // nouveau salon => nouveau message
      await setCalendar(interaction.guild.id, channel.id, null);
      const ok = await updateCalendar(interaction.client, interaction.guild.id);

      if (!ok) {
        return interaction.editReply(
          `⚠️ Salon enregistré (<#${channel.id}>) mais le calendrier n’a pas pu être publié. ` +
          "Vérifie que le bot peut voir le salon, y écrire et envoyer des intégrations."
        );
      }

      return interaction.editReply(
        `✅ Calendrier publié dans <#${channel.id}>. Il se met à jour à chaque ajout, modification ou suppression de session.`
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la configuration du calendrier");
    }
  }
};
