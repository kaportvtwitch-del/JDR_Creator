const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getGuild } = require("../../database/guildRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_gestion_list")
    .setDescription("Liste des rôles autorisés"),

  async execute(interaction) {
    if (!isAdmin(interaction)) {
      return interaction.reply({
        content: "⛔ Admin uniquement",
        ephemeral: true
      });
    }

    const guildData = await getGuild(interaction.guild.id);

    if (!guildData.allowedRoles.length) {
      return interaction.reply({ content: "❌ Aucun rôle autorisé", ephemeral: true });
    }

    const roles = guildData.allowedRoles
      .map(id => `<@&${id}>`)
      .join("\n");

    return interaction.reply({ content: `📜 Rôles autorisés :\n${roles}`, ephemeral: true });
  }
};