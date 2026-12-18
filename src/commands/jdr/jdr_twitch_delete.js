const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { deleteStreamer } = require("../../database/twitchRepository");
const { parseStreamer } = require("../../utils/twitch");
const { respondStreamers } = require("../../utils/autocomplete");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_twitch_delete")
    .setDescription("Retire un streamer Twitch de la surveillance")
    .addStringOption(o =>
      o.setName("streamer").setDescription("Streamer à retirer (pseudo ou lien)").setRequired(true).setAutocomplete(true)
    ),

  async autocomplete(interaction) {
    return respondStreamers(interaction);
  },

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    try {
      const login = parseStreamer(interaction.options.getString("streamer"));
      if (!login) return interaction.reply({ content: "❌ Pseudo ou lien Twitch invalide", ephemeral: true });

      const removed = await deleteStreamer(interaction.guild.id, login);

      return interaction.reply({
        content: removed ? `🗑️ **${login}** n’est plus surveillé` : `❌ **${login}** n’est pas dans la liste`,
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la suppression", ephemeral: true });
    }
  }
};
