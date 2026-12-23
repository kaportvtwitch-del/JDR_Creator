const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getForum, syncAllPosts } = require("../../utils/forum");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_forum_sync")
    .setDescription("Créer ou mettre à jour les sujets du forum de tous les JDR (admin)"),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      if (!(await getForum(interaction.guild))) return interaction.editReply("❌ Aucun forum défini (ou salon introuvable) : voir `/jdr_forum_set`");

      const r = await syncAllPosts(interaction.guild);
      return interaction.editReply(
        `✅ ${r.created} sujet(s) créé(s), ${r.updated} mis à jour` +
        (r.failed ? `\n⚠️ ${r.failed} en échec : vérifie les permissions du bot sur le forum` : "")
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la mise à jour du forum");
    }
  }
};
