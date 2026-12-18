const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { getGuildSettings, setGeneralChannel } = require("../../database/guildSettingsRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_annonce")
    .setDescription("Salon d'annonces général : début de chaque session, lives Twitch JDR")
    .addChannelOption(o =>
      o.setName("salon")
        .setDescription("Salon d'annonces général (sans option : affiche le salon actuel)")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    try {
      const channel = interaction.options.getChannel("salon");

      if (!channel) {
        const s = await getGuildSettings(interaction.guild.id);
        return interaction.reply({
          content: s.generalChannelId
            ? `📢 Salon d’annonces général : <#${s.generalChannelId}>`
            : "📢 Aucun salon d’annonces général défini : utilise `/jdr_annonce salon:#salon`",
          ephemeral: true
        });
      }

      await setGeneralChannel(interaction.guild.id, channel.id);

      return interaction.reply({
        content:
          `✅ Salon d’annonces général : <#${channel.id}>\n` +
          "Il recevra un message au début de chaque session (« Session en cours ! ») et les lives Twitch JDR.",
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la configuration du salon", ephemeral: true });
    }
  }
};
