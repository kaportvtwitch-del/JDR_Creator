const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { syncAccessRoles, syncNote } = require("../../utils/accessRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_acces_sync")
    .setDescription("Appliquer l’accès gestionnaires / staff / modos aux salons des JDR existants (admin)"),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      await interaction.guild.channels.fetch();
      const r = await syncAccessRoles(interaction.guild);
      if (!r.roles) return interaction.editReply("❌ Aucun rôle gestionnaire, staff ou modérateur défini");
      return interaction.editReply(`✅ Accès appliqué pour ${r.roles} rôle(s)${syncNote(r) || "\nℹ️ Aucun JDR existant"}`);
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’application des accès");
    }
  }
};
