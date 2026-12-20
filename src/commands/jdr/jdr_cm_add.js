const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { addCmRole } = require("../../database/sessionRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_cm_add")
    .setDescription("Autorise un rôle CM à consulter /jdr_session_semaine")
    .addRoleOption(o =>
      o.setName("role").setDescription("Rôle CM").setRequired(true)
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
      await addCmRole(interaction.guild.id, role.id);

      return interaction.reply({ content: `✅ ${role.name} ajouté aux rôles CM`, ephemeral: true });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de l’ajout du rôle CM", ephemeral: true });
    }
  }
};
