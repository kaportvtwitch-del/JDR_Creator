const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getSpecRoles } = require("../../database/specRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_spec_list")
    .setDescription("Liste des rôles spectateurs des JDR (admin)"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    try {
      const roles = await getSpecRoles(interaction.guild.id);

      if (!roles.length) {
        return interaction.reply({ content: "❌ Aucun rôle spectateur défini", ephemeral: true });
      }

      return interaction.reply({
        content: `👁️ Rôles spectateurs (lecture des salons JDR + connexion aux vocaux) :\n${roles.map(id => `<@&${id}>`).join("\n")}`,
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la lecture des rôles spectateurs", ephemeral: true });
    }
  }
};
