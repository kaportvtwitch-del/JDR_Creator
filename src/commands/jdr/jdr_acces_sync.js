const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { syncAllRoles, syncNote } = require("../../utils/accessRoles");
const { syncMjRole, syncNote: mjNote } = require("../../utils/mjRole");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_acces_sync")
    .setDescription("Synchroniser les rôles d’accès avec les salons des JDR existants (admin)"),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      await interaction.guild.channels.fetch();
      const r = await syncAllRoles(interaction.guild);
      const mj = await syncMjRole(interaction.guild);
      if (!r.roles && !mj) return interaction.editReply("❌ Aucun rôle gestionnaire, staff, modérateur, spectateur ou MJ défini");

      const lines = [];
      if (r.roles) lines.push(`✅ Accès appliqué pour ${r.roles} rôle(s)${syncNote(r) || "\nℹ️ Aucun JDR existant"}`);
      if (mj) lines.push(`🎲 Rôle MJ${mjNote(mj)}`);
      return interaction.editReply(lines.join("\n"));
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’application des accès");
    }
  }
};
