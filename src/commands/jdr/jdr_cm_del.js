const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { delCmRole } = require("../../database/sessionRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_cm_del")
    .setDescription("Retire un rôle CM")
    .addRoleOption(o =>
      o.setName("role").setDescription("Rôle CM à retirer").setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    try {
      const role = interaction.options.getRole("role");
      await delCmRole(interaction.guild.id, role.id);

      return interaction.reply({ content: `🗑️ ${role.name} retiré des rôles CM`, ephemeral: true });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors du retrait du rôle CM", ephemeral: true });
    }
  }
};
