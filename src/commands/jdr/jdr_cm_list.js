const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getCmRoles } = require("../../database/sessionRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_cm_list")
    .setDescription("Liste des rôles CM"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    try {
      const roles = await getCmRoles(interaction.guild.id);

      if (!roles.length) {
        return interaction.reply({ content: "❌ Aucun rôle CM défini", ephemeral: true });
      }

      return interaction.reply({
        content: `📜 Rôles CM :\n${roles.map(id => `<@&${id}>`).join("\n")}`,
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la lecture des rôles CM", ephemeral: true });
    }
  }
};
